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
http.createServer((req,res)=>{
  res.setHeader('Access-Control-Allow-Origin','*');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
  const u=new URL(req.url,'http://x');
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
