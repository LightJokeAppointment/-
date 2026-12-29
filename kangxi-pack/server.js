const http=require('http'),fs=require('fs'),path=require('path'),os=require('os'),crypto=require('crypto');
const {execFileSync}=require('child_process');
const PORT=process.env.PORT||3000;
const AAPT=process.env.AAPT||'aapt';
const ZIPALIGN=process.env.ZIPALIGN||'zipalign';
const APKSIGNER=(process.env.APKSIGNER||'apksigner').split(' ');
const ANDROID_JAR=process.env.ANDROID_JAR||'/usr/lib/android-sdk/platforms/android-23/android.jar';
const KEYSTORE=process.env.KEYSTORE||path.join(__dirname,'pack.keystore');
const OUT=path.join(os.tmpdir(),'packed'); fs.mkdirSync(OUT,{recursive:true});
for(const [b64,out] of [['dex.b64','classes.dex'],['icon.b64','icon.png'],['kangxi.b64','kangxi.apk']]){
  const f=path.join(__dirname,out);
  if(!fs.existsSync(f)&&fs.existsSync(path.join(__dirname,b64))) fs.writeFileSync(f,Buffer.from(fs.readFileSync(path.join(__dirname,b64),'utf8'),'base64'));
}
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
function pack(o){
  const name=(o.name||'我的应用').slice(0,30);
  let pkg=(o.pkg||'').trim(); if(!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(pkg)) pkg='com.kangxi.app'+crypto.randomBytes(3).toString('hex');
  const vc=Math.max(1,parseInt(o.versionCode)||1), vn=String(o.versionName||'1.0').slice(0,20);
  const code=String(o.code||''); if(!code.trim()) throw new Error('代码是空的');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pack-'));
  fs.mkdirSync(path.join(dir,'res/mipmap-xxxhdpi'),{recursive:true});
  let icon=null, ext='png';
  if(o.icon){ const m=String(o.icon).match(/^data:image\/([a-z]+);base64,(.+)$/); if(m){ icon=Buffer.from(m[2],'base64'); ext=(m[1]==='jpeg'||m[1]==='jpg')?'jpg':(m[1]==='webp'?'webp':'png'); } }
  fs.writeFileSync(path.join(dir,'res/mipmap-xxxhdpi/ic_launcher.'+ext), icon||fs.readFileSync(path.join(__dirname,'icon.png')));
  const PERMS={internet:['INTERNET','ACCESS_NETWORK_STATE'],camera:['CAMERA'],mic:['RECORD_AUDIO','MODIFY_AUDIO_SETTINGS'],location:['ACCESS_FINE_LOCATION','ACCESS_COARSE_LOCATION'],storage:['READ_MEDIA_IMAGES','READ_EXTERNAL_STORAGE'],notification:['POST_NOTIFICATIONS'],vibrate:['VIBRATE'],flashlight:['FLASHLIGHT']};
  const chosen=Array.isArray(o.permissions)?o.permissions.filter(k=>PERMS[k]):['internet'];
  const permXml=chosen.flatMap(k=>PERMS[k]).map(n=>`<uses-permission android:name="android.permission.${n}"/>`).join('\n');
  const featXml=(chosen.includes('camera')?'<uses-feature android:name="android.hardware.camera" android:required="false"/>\n':'')+(chosen.includes('location')?'<uses-feature android:name="android.hardware.location.gps" android:required="false"/>\n':'');
  fs.writeFileSync(path.join(dir,'AndroidManifest.xml'),
`<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="${pkg}" android:versionCode="${vc}" android:versionName="${esc(vn)}">
<uses-sdk android:minSdkVersion="24" android:targetSdkVersion="28"/>
${permXml}\n${featXml}
<application android:label="${esc(name)}" android:icon="@mipmap/ic_launcher" android:usesCleartextTraffic="true" android:hardwareAccelerated="true">
<activity android:name="com.kangxi.pack.MainActivity" android:exported="true" android:theme="@android:style/Theme.DeviceDefault.NoActionBar" android:configChanges="orientation|screenSize|keyboardHidden">
<intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter>
</activity></application></manifest>`);
  const base=path.join(dir,'base.apk');
  execFileSync(AAPT,['package','-f','-M',path.join(dir,'AndroidManifest.xml'),'-S',path.join(dir,'res'),'-I',ANDROID_JAR,'-F',base],{stdio:'pipe'});
  fs.writeFileSync(path.join(dir,'index.html'),code);
  execFileSync('python3',['-c',`
import zipfile,sys
zin=zipfile.ZipFile(sys.argv[1]); out=zipfile.ZipFile(sys.argv[2],'w',zipfile.ZIP_DEFLATED)
for i in zin.infolist(): out.writestr(i,zin.read(i.filename))
out.write(sys.argv[3],'classes.dex'); out.write(sys.argv[4],'assets/index.html'); out.close()
`,base,path.join(dir,'app.apk'),path.join(__dirname,'classes.dex'),path.join(dir,'index.html')],{stdio:'pipe'});
  execFileSync(ZIPALIGN,['-f','4',path.join(dir,'app.apk'),path.join(dir,'aligned.apk')],{stdio:'pipe'});
  const id=crypto.randomBytes(6).toString('hex');
  const dest=path.join(OUT,id+'.apk');
  execFileSync(APKSIGNER[0],[...APKSIGNER.slice(1),'sign','--ks',KEYSTORE,'--ks-key-alias','pack','--ks-pass','pass:123456','--key-pass','pass:123456','--out',dest,path.join(dir,'aligned.apk')],{stdio:'pipe'});
  fs.rmSync(dir,{recursive:true,force:true});
  return {id,name};
}

const TRANSFER_HTML=Buffer.from('PCFkb2N0eXBlIGh0bWw+PGh0bWwgbGFuZz0iemgtQ04iPjxoZWFkPjxtZXRhIGNoYXJzZXQ9InV0Zi04Ij48bWV0YSBuYW1lPSJ2aWV3cG9ydCIgY29udGVudD0id2lkdGg9ZGV2aWNlLXdpZHRoLGluaXRpYWwtc2NhbGU9MSI+PHRpdGxlPuW6t+aBr+S6kuS8oDwvdGl0bGU+CjxzdHlsZT5ib2R5e2ZvbnQtZmFtaWx5Oi1hcHBsZS1zeXN0ZW0sc2Fucy1zZXJpZjttYXJnaW46MDtiYWNrZ3JvdW5kOiNmNWY1Zjc7Y29sb3I6IzExMTtwYWRkaW5nOjE4cHh9aDF7Zm9udC1zaXplOjIycHg7bWFyZ2luOjZweCAwIDRweH0uc3Vie2NvbG9yOiM4ODg7Zm9udC1zaXplOjEzcHg7bWFyZ2luLWJvdHRvbToxNnB4fS5jYXJke2JhY2tncm91bmQ6I2ZmZjtib3JkZXItcmFkaXVzOjE4cHg7cGFkZGluZzoxOHB4O21hcmdpbi1ib3R0b206MTRweDt0ZXh0LWFsaWduOmNlbnRlcn0jcXJ7d2lkdGg6MjAwcHg7aGVpZ2h0OjIwMHB4fSNsaW5re3dvcmQtYnJlYWs6YnJlYWstYWxsO2NvbG9yOiMwN2MxNjA7Zm9udC1zaXplOjE0cHg7bWFyZ2luOjEwcHggMH0uYnRue2Rpc3BsYXk6YmxvY2s7d2lkdGg6MTAwJTtwYWRkaW5nOjE1cHg7YmFja2dyb3VuZDojMDdjMTYwO2NvbG9yOiNmZmY7Ym9yZGVyOjA7Ym9yZGVyLXJhZGl1czoxNHB4O2ZvbnQtc2l6ZToxNnB4O2ZvbnQtd2VpZ2h0OjYwMDtib3gtc2l6aW5nOmJvcmRlci1ib3g7dGV4dC1hbGlnbjpjZW50ZXJ9LmJ0bjJ7YmFja2dyb3VuZDojZWVlO2NvbG9yOiMxMTE7bWFyZ2luLXRvcDoxMHB4fWlucHV0W3R5cGU9ZmlsZV17ZGlzcGxheTpub25lfS5maWxle2Rpc3BsYXk6ZmxleDtqdXN0aWZ5LWNvbnRlbnQ6c3BhY2UtYmV0d2VlbjthbGlnbi1pdGVtczpjZW50ZXI7cGFkZGluZzoxMnB4IDA7Ym9yZGVyLWJvdHRvbToxcHggc29saWQgI2YwZjBmMDt0ZXh0LWFsaWduOmxlZnQ7Zm9udC1zaXplOjE1cHh9LmZpbGUgYXtjb2xvcjojMDdjMTYwO3RleHQtZGVjb3JhdGlvbjpub25lO2ZvbnQtd2VpZ2h0OjYwMDtmbGV4Om5vbmU7bWFyZ2luLWxlZnQ6MTJweH0uZW1wdHl7Y29sb3I6Izk5OTtwYWRkaW5nOjE2cHggMH0jc3R7Y29sb3I6Izg4ODtmb250LXNpemU6MTNweDttYXJnaW4tdG9wOjEwcHg7dGV4dC1hbGlnbjpjZW50ZXJ9PC9zdHlsZT48L2hlYWQ+Cjxib2R5PjxoMT7lurfmga/kupLkvKA8L2gxPjxkaXYgY2xhc3M9InN1YiI+5LiN55So5rOo5YaM77yM5LiN55So55m75b2V44CC5YWI6YCJ5oup5paH5Lu25Y+R6YCB77yM5LiK5Lyg5a6M55Sf5oiQ5LqM57u056CB77yM5a+55pa55omr56CB5omN6IO955yL5Yiw5paH5Lu277yM5LqM57u056CB5Y+q6IO955So5LiA5qyh44CCPC9kaXY+CjxkaXYgY2xhc3M9ImNhcmQiIGlkPSJxcmNhcmQiIHN0eWxlPSJkaXNwbGF5Om5vbmUiPjxpbWcgaWQ9InFyIiBhbHQ9IuS6jOe7tOeggSI+PGRpdiBpZD0ibGluayI+PC9kaXY+PGJ1dHRvbiBjbGFzcz0iYnRuIGJ0bjIiIGlkPSJjb3B5Ij7lpI3liLbpk77mjqU8L2J1dHRvbj48L2Rpdj4KPGRpdiBjbGFzcz0iY2FyZCI+PGxhYmVsIGNsYXNzPSJidG4iIGZvcj0iZiI+6YCJ5oup5paH5Lu25Y+R6YCBPC9sYWJlbD48aW5wdXQgaWQ9ImYiIHR5cGU9ImZpbGUiIG11bHRpcGxlPjxkaXYgaWQ9InN0Ij48L2Rpdj48L2Rpdj4KPGRpdiBjbGFzcz0iY2FyZCI+PGRpdiBzdHlsZT0iZm9udC13ZWlnaHQ6NzAwO3RleHQtYWxpZ246bGVmdDttYXJnaW4tYm90dG9tOjZweCI+5bey5Lyg5paH5Lu2PC9kaXY+PGRpdiBpZD0ibGlzdCI+PGRpdiBjbGFzcz0iZW1wdHkiPui/mOayoeacieaWh+S7tjwvZGl2PjwvZGl2PjwvZGl2Pgo8c2NyaXB0Pgp2YXIgcGFyYW1zPW5ldyBVUkxTZWFyY2hQYXJhbXMobG9jYXRpb24uc2VhcmNoKTsKdmFyIGNvZGU9bG9jYXRpb24ucGF0aG5hbWUuc3BsaXQoJy8nKS5maWx0ZXIoQm9vbGVhbikucG9wKCk7CnZhciBpc1NlbmRlcj1wYXJhbXMuZ2V0KCdzJyk9PT0nMSc7CmlmKGNvZGU9PT0ndHJhbnNmZXInfHwhY29kZSl7Y29kZT1NYXRoLnJhbmRvbSgpLnRvU3RyaW5nKDM2KS5zbGljZSgyLDEwKTtpc1NlbmRlcj10cnVlO2hpc3RvcnkucmVwbGFjZVN0YXRlKG51bGwsJycsJy90LycrY29kZSsnP3M9MScpO30KdmFyIGxpbms9bG9jYXRpb24ub3JpZ2luKycvdC8nK2NvZGU7CmZ1bmN0aW9uIHNob3dRcigpe2RvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdxcmNhcmQnKS5zdHlsZS5kaXNwbGF5PSdibG9jayc7CmRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdsaW5rJykudGV4dENvbnRlbnQ9bGluazsKZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3FyJykuc3JjPSdodHRwczovL2FwaS5xcnNlcnZlci5jb20vdjEvY3JlYXRlLXFyLWNvZGUvP3NpemU9NDAweDQwMCZkYXRhPScrZW5jb2RlVVJJQ29tcG9uZW50KGxpbmspO30KZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2NvcHknKS5vbmNsaWNrPWZ1bmN0aW9uKCl7bmF2aWdhdG9yLmNsaXBib2FyZCYmbmF2aWdhdG9yLmNsaXBib2FyZC53cml0ZVRleHQobGluayk7dGhpcy50ZXh0Q29udGVudD0n5bey5aSN5Yi2Jzt9OwpmdW5jdGlvbiBmbXQobil7cmV0dXJuIG4+MTA0ODU3Nj8obi8xMDQ4NTc2KS50b0ZpeGVkKDEpKycgTUInOk1hdGgubWF4KDEsTWF0aC5yb3VuZChuLzEwMjQpKSsnIEtCJzt9CmFzeW5jIGZ1bmN0aW9uIHJlZnJlc2goKXt0cnl7dmFyIHI9YXdhaXQgZmV0Y2goJy9hcGkvcm9vbS8nK2NvZGUrJy9maWxlcycpO3ZhciBkPWF3YWl0IHIuanNvbigpOwpkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbGlzdCcpLmlubmVySFRNTD1kLmZpbGVzLmxlbmd0aD9kLmZpbGVzLm1hcChmdW5jdGlvbihmKXtyZXR1cm4gJzxkaXYgY2xhc3M9ZmlsZT48c3Bhbj4nK2YubmFtZS5yZXBsYWNlKC88L2csJyZsdDsnKSsnPGJyPjxzbWFsbCBzdHlsZT0iY29sb3I6Izk5OSI+JytmbXQoZi5zaXplKSsnPC9zbWFsbD48L3NwYW4+PGEgaHJlZj0iL2FwaS9yb29tLycrY29kZSsnL2ZpbGUvJytmLmlkKyciPuS4i+i9vTwvYT48L2Rpdj4nO30pLmpvaW4oJycpOic8ZGl2IGNsYXNzPWVtcHR5Pui/mOayoeacieaWh+S7tjwvZGl2Pic7CmlmKGlzU2VuZGVyJiZkLmZpbGVzLmxlbmd0aClzaG93UXIoKTt9Y2F0Y2goZSl7fX0KZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2YnKS5vbmNoYW5nZT1hc3luYyBmdW5jdGlvbihlKXt2YXIgc3Q9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3N0Jyk7CmZvcih2YXIgZmlsZSBvZiBlLnRhcmdldC5maWxlcyl7c3QudGV4dENvbnRlbnQ9J+ato+WcqOWPkemAgSAnK2ZpbGUubmFtZSsn4oCmJzsKYXdhaXQgZmV0Y2goJy9hcGkvcm9vbS8nK2NvZGUrJy91cGxvYWQ/bmFtZT0nK2VuY29kZVVSSUNvbXBvbmVudChmaWxlLm5hbWUpLHttZXRob2Q6J1BPU1QnLGJvZHk6ZmlsZX0pO30Kc3QudGV4dENvbnRlbnQ9J+WPkemAgeWujOaIkO+8jOaKiuS6jOe7tOeggee7meWvueaWueaJqyc7c2hvd1FyKCk7cmVmcmVzaCgpO307CmFzeW5jIGZ1bmN0aW9uIGluaXQoKXsKaWYoIWlzU2VuZGVyKXsKICBpZihzZXNzaW9uU3RvcmFnZS5nZXRJdGVtKCdjbGFpbWVkJykhPT1jb2RlKXsKICAgIHZhciByPWF3YWl0IGZldGNoKCcvYXBpL3Jvb20vJytjb2RlKycvY2xhaW0nLHttZXRob2Q6J1BPU1QnfSk7CiAgICBpZighci5vayl7ZG9jdW1lbnQuYm9keS5pbm5lckhUTUw9JzxoMT7lurfmga/kupLkvKA8L2gxPjxkaXYgY2xhc3M9c3ViPui/meS4quS6jOe7tOeggeW3sue7j+eUqOi/h+S6hu+8jOivt+iuqeWvueaWuemHjeaWsOeUn+aIkOOAgjwvZGl2Pic7cmV0dXJuO30KICAgIHNlc3Npb25TdG9yYWdlLnNldEl0ZW0oJ2NsYWltZWQnLGNvZGUpOwogIH0KfQpyZWZyZXNoKCk7c2V0SW50ZXJ2YWwocmVmcmVzaCwyNTAwKTt9CmluaXQoKTsKPC9zY3JpcHQ+PC9ib2R5PjwvaHRtbD4K','base64').toString('utf8');
const ROOMS={};const CLAIMED={};
function handleTransfer(req,res,u){
  if(u.pathname==='/transfer'||/^\/t\/[a-z0-9]{4,12}$/.test(u.pathname)){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(TRANSFER_HTML);return true;}
  let cm=u.pathname.match(/^\/api\/room\/([a-z0-9]{4,12})\/claim$/);
  if(cm){if(CLAIMED[cm[1]]){res.writeHead(410,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:false,error:'used'}));return true;}
    CLAIMED[cm[1]]=true;res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}));return true;}
  let m=u.pathname.match(/^\/api\/room\/([a-z0-9]{4,12})\/(files|upload)$/);
  if(m){const code=m[1];ROOMS[code]=ROOMS[code]||[];
    if(m[2]==='files'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true,files:ROOMS[code].map(f=>({id:f.id,name:f.name,size:f.data.length}))}));return true;}
    const chunks=[];let size=0;
    req.on('data',c=>{size+=c.length;if(size>200*1024*1024)req.destroy();chunks.push(c);});
    req.on('end',()=>{const name=(u.searchParams.get('name')||'file').slice(0,120);
      ROOMS[code].push({id:crypto.randomBytes(4).toString('hex'),name,data:Buffer.concat(chunks)});
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}));});
    return true;}
  m=u.pathname.match(/^\/api\/room\/([a-z0-9]{4,12})\/file\/([a-f0-9]+)$/);
  if(m){const f=(ROOMS[m[1]]||[]).find(x=>x.id===m[2]);
    if(!f){res.writeHead(404);res.end('not found');return true;}
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':f.data.length,'Content-Disposition':'attachment; filename*=UTF-8\'\''+encodeURIComponent(f.name)});
    res.end(f.data);return true;}
  return false;
}

http.createServer((req,res)=>{
  res.setHeader('Access-Control-Allow-Origin','*');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
  const u=new URL(req.url,'http://x');
  if(handleTransfer(req,res,u))return;
  if(u.pathname==='/'){res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8'});return res.end('康息打包服务正常');}
  if(u.pathname==='/kangxi.apk'){
    const f=path.join(__dirname,'kangxi.apk');
    if(fs.existsSync(f)){res.writeHead(200,{'Content-Type':'application/vnd.android.package-archive','Content-Disposition':'attachment; filename="kangxi.apk"','Content-Length':fs.statSync(f).size});return fs.createReadStream(f).pipe(res);}
  }
  const dl=u.pathname.match(/^\/dl\/([a-f0-9]+)\.apk$/);
  if(dl){const f=path.join(OUT,dl[1]+'.apk');
    if(fs.existsSync(f)){res.writeHead(200,{'Content-Type':'application/vnd.android.package-archive','Content-Disposition':'attachment; filename="app.apk"','Content-Length':fs.statSync(f).size});return fs.createReadStream(f).pipe(res);}
    res.writeHead(404);return res.end('not found');}
  if(u.pathname==='/pack'&&req.method==='POST'){
    let body=''; req.on('data',c=>{body+=c; if(body.length>8e6) req.destroy();});
    req.on('end',()=>{ try{
      const r=pack(JSON.parse(body));
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify({ok:true,url:'/dl/'+r.id+'.apk'}));
    }catch(e){ res.writeHead(500,{'Content-Type':'application/json'});
      res.end(JSON.stringify({ok:false,error:String(e.stderr||e.message).slice(0,300)})); }});
    return;
  }
  res.writeHead(404);res.end('not found');
}).listen(PORT,()=>console.log('pack server on '+PORT));
