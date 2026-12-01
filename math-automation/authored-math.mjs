// Only explicit editor notation is structural. Keep free-form prose, URLs and ordinary slashes literal.
import {numericTimes} from './math-notation.mjs?v=1';

import {typeRuns,NUMBER_SCALE} from './math-type.mjs?v=5';

function styledText(value){
  const fragment=document.createDocumentFragment();
  for(const run of typeRuns(value)){
    const span=document.createElement('span');
    span.dataset.face=run.options.fontFace;span.style.fontFamily=run.options.fontFace;
    span.style.fontStyle=run.options.italic?'italic':'normal';
    if(run.number)span.style.fontSize=NUMBER_SCALE+'em';
    span.textContent=run.text;fragment.append(span);
  }
  return fragment;
}

function groupEnd(text,start,open,close){
  let depth=0;
  for(let i=start;i<text.length && text[i]!=='\n';i++){
    if(text[i]===open) depth++;
    if(text[i]===close && --depth===0) return i;
  }
  return -1;
}

export function mathParts(text){
  const parts=[];
  let from=0;
  for(let i=0;i<text.length;i++){
    let part,end;
    if(text[i]==='('){
      const middle=groupEnd(text,i,'(',')');
      if(middle<0 || !['/','⁄'].includes(text[middle+1]) || text[middle+2]!=='(') continue;
      end=groupEnd(text,middle+2,'(',')');
      if(end<0) continue;
      part={type:'fraction',top:text.slice(i+1,middle),bottom:text.slice(middle+3,end)};
    }else if(text.startsWith('^{',i)){
      end=groupEnd(text,i+1,'{','}');
      if(end<0) continue;
      part={type:'power',value:text.slice(i+2,end)};
    }else continue;
    if(from<i) parts.push(text.slice(from,i));
    parts.push(part);
    i=end;
    from=end+1;
  }
  if(from<text.length) parts.push(text.slice(from));
  return parts;
}

export function mathFragment(value,plain=styledText){
  const fragment=document.createDocumentFragment();
  for(const part of mathParts(numericTimes(value))){
    if(typeof part==='string'){fragment.append(plain(part));continue;}
    if(part.type==='power'){
      const sup=document.createElement('sup');
      sup.style.cssText='font-size:64%;line-height:0';
      sup.append(mathFragment(part.value,plain));fragment.append(sup);continue;
    }
    const frac=document.createElement('span');
    frac.style.cssText='display:inline-flex;vertical-align:middle;flex-direction:column;text-align:center;line-height:1.13;font-size:92%;margin:0 .07em;white-space:nowrap';
    frac.setAttribute('aria-label',part.bottom+'분의 '+part.top);
    for(const [i,value] of [part.top,part.bottom].entries()){
      const cell=document.createElement('span');
      cell.style.padding='0 .09em';
      if(i===0){cell.dataset.rule='1';cell.style.borderBottom='2px solid currentColor';}
      cell.append(mathFragment(value,plain));frac.append(cell);
    }
    fragment.append(frac);
  }
  return fragment;
}

// QuizN cells contain plain text. Retain parentheses around compound operands.
export function linearMath(text){
  const operand=value=>/^[+−-]?[\p{L}\d.]+$/u.test(value)?value:'('+value+')';
  return mathParts(text).map(part=>{
    if(typeof part==='string') return part;
    if(part.type==='power') return '^'+operand(linearMath(part.value));
    return operand(linearMath(part.top))+'/'+operand(linearMath(part.bottom));
  }).join('');
}
