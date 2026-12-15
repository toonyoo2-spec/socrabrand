import { requestWithTimeout } from './network.mjs?v=1';
const scope = 'https://www.googleapis.com/auth/drive';
const pptxMime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const slidesMime = 'application/vnd.google-apps.presentation';
const folderMime = 'application/vnd.google-apps.folder';
const driveApi = 'https://www.googleapis.com/drive/v3/';
let ready;

export function prepareGoogleDrive() {
  ready ??= Promise.all([
    requestWithTimeout(new URL('../lesson-notes/config.json', import.meta.url)).then(response => {
      if (!response.ok) throw Error('Google 연결 설정을 읽을 수 없습니다.');
      return response.json();
    }),
    new Promise((resolve, reject) => {
      if (window.google?.accounts?.oauth2) return resolve();
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.onload = resolve;
      script.onerror = () => reject(Error('Google 연결을 준비하지 못했습니다.'));
      document.head.append(script);
    }),
  ]).then(([config]) => config.googleClientId).catch(error => {
    ready = null;
    throw error;
  });
  return ready;
}

function checkGoogleResponse(response, message) {
  if (!response.ok) throw Error(message);
  return response.json();
}

export async function connectStaffGoogle(requiredScope) {
  const clientId = await prepareGoogleDrive();
  const token = await new Promise((resolve, reject) => {
    window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: 'openid email ' + requiredScope,
      include_granted_scopes: false,
      hd: 'socra.ai',
      callback: result => {
        if (!result.access_token || !requiredScope.split(' ').every(item => String(result.scope).split(' ').includes(item))) {
          reject(Error('이 작업에 필요한 Google 권한을 확인해 주세요.'));
          return;
        }
        resolve(result.access_token);
      },
      error_callback: () => reject(Error('Google 계정 선택을 취소했습니다.')),
    }).requestAccessToken({ prompt: 'select_account' });
  });
  const headers = { Authorization: 'Bearer ' + token };
  const profile = await requestWithTimeout('https://www.googleapis.com/oauth2/v3/userinfo', { headers, cache: 'no-store' })
    .then(r => checkGoogleResponse(r, 'Google 계정 정보를 확인하지 못했습니다.'));
  if (profile.email_verified !== true || !/^[^@]+@socra\.ai$/i.test(profile.email)) {
    throw Error('회사 Google 계정(@socra.ai)으로 연결해 주세요.');
  }
  return { headers, email: profile.email };
}

export function connectStaffDrive() {
  return connectStaffGoogle(scope);
}

async function drivePages(connection, resource, params, key) {
  const items = [];
  const query = new URLSearchParams(params);
  for (;;) {
    const response = await requestWithTimeout(driveApi + resource + '?' + query, { headers:connection.headers, cache:'no-store' });
    const page = await checkGoogleResponse(response, 'Google Drive 폴더를 불러오지 못했습니다.');
    items.push(...(page[key] ?? []));
    if (!page.nextPageToken) return items;
    query.set('pageToken', page.nextPageToken);
  }
}

export async function listSharedDrives(connection) {
  const drives = await drivePages(connection, 'drives', {
    pageSize:'100', fields:'nextPageToken,drives(id,name,capabilities(canAddChildren))',
  }, 'drives');
  return drives.map(drive => ({ ...drive, driveId:drive.id, canAddChildren:drive.capabilities?.canAddChildren !== false }));
}

function fileId(id) {
  if (!/^[A-Za-z0-9_-]+$/.test(id ?? '')) throw Error('선택한 Google Drive 폴더를 확인해 주세요.');
  return id;
}

function folderQuery(folder) {
  return folder.driveId
    ? { supportsAllDrives:'true', includeItemsFromAllDrives:'true', corpora:'drive', driveId:fileId(folder.driveId) }
    : { supportsAllDrives:'true', corpora:'user' };
}

export async function listDriveFolders(connection, folder) {
  const files = await drivePages(connection, 'files', {
    ...folderQuery(folder), q:"trashed = false and '" + fileId(folder.id) + "' in parents and mimeType = '" + folderMime + "'",
    orderBy:'name_natural', pageSize:'100', fields:'nextPageToken,files(id,name,driveId,capabilities(canAddChildren))',
  }, 'files');
  return files.map(file => ({ ...file, canAddChildren:file.capabilities?.canAddChildren === true }));
}

export function folderDestination(input) {
  let url;
  try { url = new URL(input.trim()); } catch { /* Invalid folder link. */ }
  const id = url?.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]+)\/?$/)?.[1];
  const key = url?.searchParams.get('resourcekey') || '';
  if (!id || url.origin !== 'https://drive.google.com' || url.username || url.password || (key && !/^[A-Za-z0-9_-]+$/.test(key))) {
    throw Error('슬라이드를 저장할 Google Drive 폴더 주소를 입력해 주세요.');
  }
  return { id, key, url:'https://drive.google.com/drive/folders/' + id + (key ? '?resourcekey=' + key : '') };
}

export async function openDestinationFolder(connection, destination) {
  const headers = { ...connection.headers };
  if (destination.key) headers['X-Goog-Drive-Resource-Keys'] = destination.id + '/' + destination.key;
  const folder = await requestWithTimeout(driveApi + 'files/' + destination.id + '?supportsAllDrives=true&fields=id,mimeType,driveId,trashed,capabilities(canAddChildren)', { headers, cache:'no-store' })
    .then(r => checkGoogleResponse(r, '연결한 Google 계정으로 저장 폴더를 열 수 없습니다.'));
  if (folder.trashed || folder.mimeType !== folderMime || !folder.capabilities?.canAddChildren) throw Error('연결한 Google 계정에 이 폴더의 저장 권한이 없습니다.');
  return { ...folder, resourceKey:destination.key, canAddChildren:true };
}

function slidesEditUrl(file) {
  if (file.mimeType !== slidesMime || !/^[A-Za-z0-9_-]+$/.test(file.id ?? '')) {
    throw Error('Google 프레젠테이션으로 저장됐는지 확인하지 못했습니다.');
  }
  return 'https://docs.google.com/presentation/d/' + file.id + '/edit';
}

export async function highestDriveVersion(connection,folder,title) {
  const parent=fileId(folder.id), headers={...connection.headers};
  if(folder.resourceKey) headers['X-Goog-Drive-Resource-Keys']=parent+'/'+folder.resourceKey;
  const files=await drivePages({headers},'files',{
    ...folderQuery(folder),q:"trashed = false and '"+parent+"' in parents and name contains '"+title+"'",
    fields:'nextPageToken,files(name,mimeType)',pageSize:'100'
  },'files');
  let highest=0;
  for(const file of files){
    if(![pptxMime,slidesMime].includes(file.mimeType)) continue;
    const base=file.name.replace(/\.pptx$/i,'');
    if(base===title) highest=Math.max(highest,1);
    if(base.startsWith(title+'_v')){
      const suffix=base.slice(title.length+2);
      if(/^[1-9][0-9]*$/.test(suffix)) highest=Math.max(highest,Number(suffix));
    }
  }
  return highest;
}

// Retrying the same transfer reuses its result. A new generation always creates
// a separate Drive file, so every earlier document and its edits keep their URL.
export async function saveSlidesToStaffDrive(connection, blob, name, submission, folder, beforeWrite, generation, version, description) {
  const parent=fileId(folder.id), headers={...connection.headers};
  if(folder.resourceKey) headers['X-Goog-Drive-Resource-Keys']=parent+'/'+folder.resourceKey;
  if(!folder.canAddChildren) throw Error('이 폴더에는 파일을 저장할 수 없습니다.');
  const bytes=new TextEncoder().encode(JSON.stringify([parent,name,version,generation]));
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  const key=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  const lookup=()=>drivePages({headers},'files',{
    ...folderQuery(folder),q:"trashed = false and '"+parent+"' in parents and mimeType = '"+slidesMime+"' and appProperties has { key='socraMathGeneration' and value='"+key+"' }",
    fields:'nextPageToken,files(id,mimeType)',pageSize:'100'
  },'files');
  const files=await lookup();
  if(files.length) return slidesEditUrl(files[0]);
  if (typeof blob === 'function') blob = await blob();
  await beforeWrite();
  if(!Number.isSafeInteger(version) || version<1) throw Error('PPT 버전 번호를 확인해 주세요.');
  const path='https://www.googleapis.com/upload/drive/v3/files';
  const start = await requestWithTimeout(path + '?uploadType=resumable&supportsAllDrives=true&fields=id,mimeType', {
    method:'POST',
    headers: { ...headers, 'Content-Type': 'application/json',
      'X-Upload-Content-Type': pptxMime, 'X-Upload-Content-Length': String(blob.size) },
    body: JSON.stringify({name:name+'_v'+version,description,mimeType:slidesMime,parents:[parent],
      appProperties:{socraMathSubmission:submission,socraMathGeneration:key,socraMathVersion:String(version)}}),
  });
  if (!start.ok) throw Error('Google Drive에서 저장을 시작하지 못했습니다.');
  const session = start.headers.get('location');
  if (!session) throw Error('Google Drive 저장 주소를 받지 못했습니다.');
  const location = new URL(session);
  if (location.origin !== 'https://www.googleapis.com' || !location.pathname.startsWith('/upload/drive/')) {
    throw Error('Google Drive 저장 주소가 올바르지 않습니다.');
  }
  await beforeWrite();
  try {
    const uploaded = await requestWithTimeout(location.href, {
      method: 'PUT', headers: { ...headers, 'Content-Type': pptxMime }, body: blob,
    }, 120000).then(response => checkGoogleResponse(response, 'Google Drive에 프레젠테이션을 저장하지 못했습니다.'));
    return slidesEditUrl(uploaded);
  } catch (error) {
    // Drive may have committed the PUT even if the connection dropped.
    const confirmed=await lookup().catch(()=>[]);
    if (confirmed.length===1) return slidesEditUrl(confirmed[0]);
    throw error;
  }
}
