import { PC_GATE_BOT_UA_PATTERN, PC_GATE_EXCLUDED_PREFIXES } from "./pc-gate";

const EXCLUDED_PREFIXES_JSON = JSON.stringify(PC_GATE_EXCLUDED_PREFIXES);
const BOT_UA_PATTERN_JSON = JSON.stringify(PC_GATE_BOT_UA_PATTERN);

export const PC_GATE_BOOTSTRAP_SCRIPT = `(function(){try{var ua=navigator.userAgent||"";var tp=navigator.maxTouchPoints||0;var p=location.pathname||"/";while(p.length>1&&p.charAt(p.length-1)==="/")p=p.slice(0,-1);var mobile=/iPhone|iPad|iPod|Android/i.test(ua)||(tp>1&&!/Windows/i.test(ua));var bot=new RegExp(${BOT_UA_PATTERN_JSON},"i").test(ua);var excluded=${EXCLUDED_PREFIXES_JSON}.some(function(x){return p===x||p.indexOf(x+"/")===0;});if(!mobile&&!bot&&!excluded)document.documentElement.setAttribute("data-pc-gate","on");}catch(e){}})();`;
