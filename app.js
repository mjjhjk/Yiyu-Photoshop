(function(){
'use strict';
const $=id=>document.getElementById(id), log=x=>$('status').textContent=x;
const languages={EN:'英语',DE:'德语',FR:'法语',IT:'意大利语',ES:'西班牙语',ZH:'简体中文'};
const colors=['#66baff','#f7d853','#c495ff','#83cf75','#ff9842','#ff6767'];
const press=(b,v)=>b.setAttribute('aria-pressed',String(v)),on=b=>b.getAttribute('aria-pressed')==='true';
const cep=window.__adobe_cep__;
function host(...args){
 return new Promise((resolve,reject)=>cep.evalScript('ML3('+args.map(x=>JSON.stringify(x)).join(',')+')',r=>{
 if(r&&r.startsWith('OK'))resolve(r.slice(2));else reject(Error(r&&r.startsWith('ERR')?r.slice(3):'PS 接口未就绪，请重新打开面板'));
 }));
}
function service(op,extras={}){
 return new Promise((resolve,reject)=>{
 const req=window.cep_node?window.cep_node.require:require;
 const path=req('path'),buf=req('buffer').Buffer;
 const dir=decodeURIComponent(cep.getSystemPath('extension')).replace(/^file:\/+/i,'');
 const cmd=req('fs').readFileSync(path.join(dir,'service.ps1'),'utf8');
 const child=req('child_process').spawn(path.join(req('process').env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
 ['-NoProfile','-NonInteractive','-EncodedCommand',buf.from(cmd,'utf16le').toString('base64')],{windowsHide:true});
 let out='';child.stdout.setEncoding('utf8');child.stdout.on('data',s=>out+=s);child.stderr.resume();
 const fail=()=>reject(Error('无法启动 Windows PowerShell'));
 child.on('error',fail);child.stdin.on('error',fail);
 child.on('close',code=>{
 if(code||out.startsWith('FAIL'))return reject(Error(({FAIL403:'密钥或账户权限无效',FAIL456:'DeepL 额度已用完',FAIL429:'请求过多，请稍后重试'})[out]||'操作失败，请检查密钥、PowerShell 或网络 '+out.replace(/[^0-9]/g,'').slice(0,3)));
 if(out==='NO_KEY')return reject(Error('请先在设置中保存 DeepL API Key'));
 resolve(out);
 });
 child.stdin.end(buf.from(JSON.stringify({op,...extras})).toString('base64'));
 });
}
function task(el,fn){
 el.onclick=async()=>{
 const all=document.querySelectorAll('button,input');
 all.forEach(b=>b.disabled=true);log('处理中…');
 try{log(await fn())}catch(e){log(e.message)}finally{all.forEach(b=>b.disabled=false)}
 };
}
Object.keys(languages).forEach((k,i)=>{
 const b=document.createElement('button');b.innerHTML='<i style="background:'+colors[i]+'"></i>'+languages[k];
 $('switch').appendChild(b);task(b,()=>host('switch',k));
 if(i){const a=document.createElement('button');a.textContent=languages[k];a.dataset.lang=k;press(a,i===1);a.onclick=()=>press(a,!on(a));$('targets').appendChild(a)}
});
const scopes=Array.from($('scope').children);
scopes.forEach(b=>b.onclick=()=>scopes.forEach(c=>press(c,c===b)));
task($('scan'),()=>host('scan'));
task($('fit'),()=>host('fit'));
async function statusKey(){$('saved').textContent=(await service('status'))==='True'?'已保存':'未设置'}
task($('settings'),async()=>{
 const show=$('prefs').hidden;$('prefs').hidden=!show;$('home').hidden=show;$('settings').textContent=show?'返回':'设置';$('key').value='';
 if(show)await statusKey();return show?'仅保存在本机。':'就绪';
});
task($('save'),async()=>{
 const key=$('key').value.trim();if(!key||/\s/.test(key))throw Error('请输入有效密钥');
 $('key').value='';await service('save',{key});await statusKey();return '已加密保存';
});
task($('clear'),async()=>{if(!confirm('清除本插件保存的密钥？'))return '已取消';$('key').value='';await service('clear');await statusKey();return '已清除'});
task($('test'),async()=>{if(await service('test')!=='OK')throw Error('连接失败');return 'DeepL 连接成功'});
task($('go'),async()=>{
 const langs=Array.from($('targets').children).filter(on).map(b=>b.dataset.lang);
 if(!langs.length)throw Error('请选择目标语言');
 if(await service('status')!=='True')throw Error('请先在设置中保存 DeepL API Key');
 const selected=on(scopes[0]),texts=(await host('prepare','',selected,$('smart').checked)).split('|').map(decodeURIComponent);
 if(!confirm('将'+(selected?'选中范围':'整个文档')+'的 '+texts.length+' 个英文图层文字发往 DeepL，生成或更新 '+langs.map(k=>languages[k]).join('、')+' 版本？'))return '已取消';
 const output=[];
 for(const lang of langs){
 const row=[lang];
 for(let i=0;i<texts.length;){
 const batch=[];let n=0;
 while(i<texts.length&&batch.length<20){
 const len=encodeURIComponent(JSON.stringify(texts[i])).length;
 if(len>110000)throw Error('单层文字过长，请分层');
 if(n+len>110000)break;
 n+=len;batch.push(texts[i++]);
 }
 log('正在翻译为'+languages[lang]+' · '+i+'/'+texts.length+'，请勿编辑文档');
 const res=JSON.parse(await service('translate',{lang:lang==='ZH'?'ZH-HANS':lang,text:batch}));
 if(!Array.isArray(res)||res.length!==batch.length)throw Error('译文数量不符');
 row.push(...res.map(encodeURIComponent));
 }
 output.push(row.join('|'));
 }
 log('正在写入并测量文字…');return host('apply',output.join(';'));
});

})();
