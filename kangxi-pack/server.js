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

const TRANSFER_HTML=Buffer.from('PCFkb2N0eXBlIGh0bWw+PGh0bWwgbGFuZz0iemgtQ04iPjxoZWFkPjxtZXRhIGNoYXJzZXQ9InV0Zi04Ij48bWV0YSBuYW1lPSJ2aWV3cG9ydCIgY29udGVudD0id2lkdGg9ZGV2aWNlLXdpZHRoLGluaXRpYWwtc2NhbGU9MSI+PHRpdGxlPuW6t+aBr+e9keebmDwvdGl0bGU+CjxzdHlsZT5ib2R5e2ZvbnQtZmFtaWx5Oi1hcHBsZS1zeXN0ZW0sc2Fucy1zZXJpZjttYXJnaW46MDtiYWNrZ3JvdW5kOiNmZmY7Y29sb3I6IzExMTtwYWRkaW5nLWJvdHRvbTo3NnB4fQoudG9we2Rpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7anVzdGlmeS1jb250ZW50OnNwYWNlLWJldHdlZW47cGFkZGluZzoxNnB4IDE4cHggOHB4fWgxe2ZvbnQtc2l6ZToyMHB4O21hcmdpbjowfQouYWRke3dpZHRoOjM4cHg7aGVpZ2h0OjM4cHg7Ym9yZGVyLXJhZGl1czo1MCU7Ym9yZGVyOjEuNXB4IHNvbGlkICMzMzM7YmFja2dyb3VuZDojZmZmO2ZvbnQtc2l6ZToyMnB4O2xpbmUtaGVpZ2h0OjF9Ci5yb3d7ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtwYWRkaW5nOjE0cHggMThweDtib3JkZXItYm90dG9tOjFweCBzb2xpZCAjZjNmM2YzfQouaWNvbnt3aWR0aDo1MnB4O2hlaWdodDo0MHB4O2ZsZXg6bm9uZTttYXJnaW4tcmlnaHQ6MTRweDtkaXNwbGF5OmZsZXg7YWxpZ24taXRlbXM6Y2VudGVyO2p1c3RpZnktY29udGVudDpjZW50ZXI7Zm9udC1zaXplOjM0cHh9Ci5uYW1le2ZvbnQtc2l6ZToxNnB4fS5kYXRle2NvbG9yOiM5OTk7Zm9udC1zaXplOjEzcHg7bWFyZ2luLXRvcDozcHh9LmRvdHN7bWFyZ2luLWxlZnQ6YXV0bztjb2xvcjojYmJiO2JhY2tncm91bmQ6I2Y2ZjZmNjtib3JkZXI6MDtib3JkZXItcmFkaXVzOjk5cHg7cGFkZGluZzoycHggMTJweDtmb250LXNpemU6MTZweH0KLnRhYmJhcntwb3NpdGlvbjpmaXhlZDtsZWZ0OjA7cmlnaHQ6MDtib3R0b206MDtiYWNrZ3JvdW5kOiNmZmY7Ym9yZGVyLXRvcDoxcHggc29saWQgI2VlZTtkaXNwbGF5OmZsZXg7cGFkZGluZzo4cHggMCAxNHB4fQoudGFie2ZsZXg6MTt0ZXh0LWFsaWduOmNlbnRlcjtjb2xvcjojNjY2O2ZvbnQtc2l6ZToxM3B4fS50YWIgYntkaXNwbGF5OmJsb2NrO2ZvbnQtc2l6ZToyMnB4O2ZvbnQtd2VpZ2h0OjQwMH0udGFiLm9ue2NvbG9yOiMyZjdjZjZ9Ci5zaGVldHtwb3NpdGlvbjpmaXhlZDtpbnNldDowO2JhY2tncm91bmQ6cmdiYSgwLDAsMCwuNDUpO2Rpc3BsYXk6bm9uZTthbGlnbi1pdGVtczpmbGV4LWVuZDt6LWluZGV4Ojl9Ci5zaGVldCBkaXZ7YmFja2dyb3VuZDojZmZmO3dpZHRoOjEwMCU7Ym9yZGVyLXJhZGl1czoxOHB4IDE4cHggMCAwO3BhZGRpbmc6MTBweCAwIDI0cHh9Ci5zaGVldCBidXR0b257ZGlzcGxheTpibG9jazt3aWR0aDoxMDAlO3BhZGRpbmc6MTVweDtiYWNrZ3JvdW5kOm5vbmU7Ym9yZGVyOjA7Zm9udC1zaXplOjE2cHg7dGV4dC1hbGlnbjpjZW50ZXJ9CiNxcmJveHtwb3NpdGlvbjpmaXhlZDtpbnNldDowO2JhY2tncm91bmQ6cmdiYSgwLDAsMCwuNSk7ZGlzcGxheTpub25lO2FsaWduLWl0ZW1zOmNlbnRlcjtqdXN0aWZ5LWNvbnRlbnQ6Y2VudGVyO3otaW5kZXg6MTB9CiNxcmJveCBkaXZ7YmFja2dyb3VuZDojZmZmO2JvcmRlci1yYWRpdXM6MThweDtwYWRkaW5nOjIycHg7dGV4dC1hbGlnbjpjZW50ZXI7bWF4LXdpZHRoOjMyMHB4O3dpZHRoOjg2JX0KI3Fye3dpZHRoOjIxMHB4O2hlaWdodDoyMTBweH0jbGlua3t3b3JkLWJyZWFrOmJyZWFrLWFsbDtjb2xvcjojMDdjMTYwO2ZvbnQtc2l6ZToxM3B4O21hcmdpbjoxMHB4IDB9Ci5idG57d2lkdGg6MTAwJTtwYWRkaW5nOjEzcHg7YmFja2dyb3VuZDojMDdjMTYwO2NvbG9yOiNmZmY7Ym9yZGVyOjA7Ym9yZGVyLXJhZGl1czoxMnB4O2ZvbnQtc2l6ZToxNXB4O2ZvbnQtd2VpZ2h0OjYwMH0KLmVtcHR5e2NvbG9yOiM5OTk7dGV4dC1hbGlnbjpjZW50ZXI7cGFkZGluZzo2MHB4IDB9aW5wdXRbdHlwZT1maWxlXXtkaXNwbGF5Om5vbmV9I3N0e3RleHQtYWxpZ246Y2VudGVyO2NvbG9yOiM4ODg7Zm9udC1zaXplOjEzcHg7cGFkZGluZzo4cHh9PC9zdHlsZT48L2hlYWQ+Cjxib2R5Pgo8ZGl2IGNsYXNzPSJ0b3AiPjxoMSBpZD0idGl0bGUiPue9keebmDwvaDE+PGJ1dHRvbiBjbGFzcz0iYWRkIiBpZD0iYWRkQnRuIj4rPC9idXR0b24+PC9kaXY+CjxkaXYgaWQ9InN0Ij48L2Rpdj48ZGl2IGlkPSJsaXN0Ij48L2Rpdj4KPGlucHV0IGlkPSJmIiB0eXBlPSJmaWxlIiBtdWx0aXBsZT4KPGRpdiBjbGFzcz0ic2hlZXQiIGlkPSJzaGVldCI+PGRpdiBpZD0ic2hlZXRCdG5zIj48L2Rpdj48L2Rpdj4KPGRpdiBpZD0icXJib3giPjxkaXYgc3R5bGU9InBvc2l0aW9uOnJlbGF0aXZlIj48YnV0dG9uIG9uY2xpY2s9ImRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdxcmJveCcpLnN0eWxlLmRpc3BsYXk9J25vbmUnIiBzdHlsZT0icG9zaXRpb246YWJzb2x1dGU7cmlnaHQ6MTJweDt0b3A6MTJweDtib3JkZXI6MDtiYWNrZ3JvdW5kOiNmM2YzZjM7Ym9yZGVyLXJhZGl1czo1MCU7d2lkdGg6MzJweDtoZWlnaHQ6MzJweCI+4pyVPC9idXR0b24+CjxkaXYgc3R5bGU9ImRpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7Z2FwOjEycHg7dGV4dC1hbGlnbjpsZWZ0Ij48c3BhbiBzdHlsZT0iZm9udC1zaXplOjQwcHgiPvCfk4E8L3NwYW4+PHNwYW4+PGIgaWQ9InNoYXJlTmFtZSI+PC9iPjxicj48c21hbGwgc3R5bGU9ImNvbG9yOiM5OTkiIGlkPSJzaGFyZURhdGUiPjwvc21hbGw+PC9zcGFuPjwvZGl2Pgo8aHIgc3R5bGU9ImJvcmRlcjowO2JvcmRlci10b3A6MXB4IHNvbGlkICNlZWU7bWFyZ2luOjE2cHggMCI+PGltZyBpZD0icXIiPjxkaXYgaWQ9ImxpbmsiPjwvZGl2Pgo8ZGl2IHN0eWxlPSJkaXNwbGF5OmZsZXg7anVzdGlmeS1jb250ZW50OnNwYWNlLWFyb3VuZDttYXJnaW46MTRweCAwIj4KPHNwYW4+8J+UtTxicj48c21hbGw+UVE8L3NtYWxsPjwvc3Bhbj48c3Bhbj7wn5+iPGJyPjxzbWFsbD7lvq7kv6E8L3NtYWxsPjwvc3Bhbj48c3Bhbj7wn5S0PGJyPjxzbWFsbD7lvq7ljZo8L3NtYWxsPjwvc3Bhbj48c3Bhbj7wn5+jPGJyPjxzbWFsbD7mnIvlj4vlnIg8L3NtYWxsPjwvc3Bhbj4KPHNwYW4gaWQ9ImNvcHlMaW5rIiBzdHlsZT0iY3Vyc29yOnBvaW50ZXIiPvCflJc8YnI+PHNtYWxsPuWkjeWItumTvuaOpTwvc21hbGw+PC9zcGFuPjwvZGl2Pgo8ZGl2IHN0eWxlPSJiYWNrZ3JvdW5kOiNmN2Y3Zjc7Ym9yZGVyLXJhZGl1czoxMnB4O3BhZGRpbmc6MTRweDt0ZXh0LWFsaWduOmxlZnQiPvCflJIg5o+Q5Y+W56CB77yaPHNwYW4gaWQ9InBpbiIgc3R5bGU9ImNvbG9yOiMyZjdjZjY7Zm9udC1zaXplOjE4cHgiPjwvc3Bhbj48L2Rpdj4KPC9kaXY+PC9kaXY+CjxkaXYgY2xhc3M9InRhYmJhciI+PGRpdiBjbGFzcz0idGFiIj48Yj7ijII8L2I+6aaW6aG1PC9kaXY+PGRpdiBjbGFzcz0idGFiIG9uIj48Yj7imIE8L2I+572R55uYPC9kaXY+PGRpdiBjbGFzcz0idGFiIj48Yj7wn5GkPC9iPuaIkeeahDwvZGl2PjwvZGl2Pgo8c2NyaXB0Pgp2YXIgZHJpdmU9bG9jYWxTdG9yYWdlLmdldEl0ZW0oJ2t4X2RyaXZlJyk7CmlmKCFkcml2ZSl7ZHJpdmU9TWF0aC5yYW5kb20oKS50b1N0cmluZygzNikuc2xpY2UoMiwxMik7bG9jYWxTdG9yYWdlLnNldEl0ZW0oJ2t4X2RyaXZlJyxkcml2ZSk7fQp2YXIgZm9sZGVyPScnLCBpdGVtcz1bXTsKZnVuY3Rpb24gZm10RGF0ZSh0KXt2YXIgZD1uZXcgRGF0ZSh0KTtyZXR1cm4gZC5nZXRGdWxsWWVhcigpKyctJytTdHJpbmcoZC5nZXRNb250aCgpKzEpLnBhZFN0YXJ0KDIsJzAnKSsnLScrU3RyaW5nKGQuZ2V0RGF0ZSgpKS5wYWRTdGFydCgyLCcwJykrJyAnK1N0cmluZyhkLmdldEhvdXJzKCkpLnBhZFN0YXJ0KDIsJzAnKSsnOicrU3RyaW5nKGQuZ2V0TWludXRlcygpKS5wYWRTdGFydCgyLCcwJykrJzonK1N0cmluZyhkLmdldFNlY29uZHMoKSkucGFkU3RhcnQoMiwnMCcpO30KYXN5bmMgZnVuY3Rpb24gcmVmcmVzaCgpe3ZhciByPWF3YWl0IGZldGNoKCcvYXBpL2RyaXZlLycrZHJpdmUrJy9saXN0Jyk7dmFyIGQ9YXdhaXQgci5qc29uKCk7aXRlbXM9ZC5pdGVtczsKZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3RpdGxlJykudGV4dENvbnRlbnQ9Zm9sZGVyfHwn572R55uYJzsKdmFyIHJvd3M9aXRlbXMuZmlsdGVyKGZ1bmN0aW9uKHgpe3JldHVybiB4LmZvbGRlcj09PWZvbGRlcjt9KTsKaWYoZm9sZGVyKXJvd3M9W3tpZDonLi4nLG5hbWU6J+i/lOWbnuS4iuS4gOe6pycsaXNGb2xkZXI6dHJ1ZSx0aW1lOkRhdGUubm93KCl9XS5jb25jYXQocm93cyk7CmRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdsaXN0JykuaW5uZXJIVE1MPXJvd3MubGVuZ3RoP3Jvd3MubWFwKGZ1bmN0aW9uKHgpewpyZXR1cm4gJzxkaXYgY2xhc3M9cm93IGRhdGEtaWQ9IicreC5pZCsnIj48ZGl2IGNsYXNzPWljb24+JysoeC5pc0ZvbGRlcj8n8J+TgSc6J/Cfk4QnKSsnPC9kaXY+PGRpdj48ZGl2IGNsYXNzPW5hbWU+Jyt4Lm5hbWUucmVwbGFjZSgvPC9nLCcmbHQ7JykrJzwvZGl2PjxkaXYgY2xhc3M9ZGF0ZT4nK2ZtdERhdGUoeC50aW1lKSsnPC9kaXY+PC9kaXY+PGJ1dHRvbiBjbGFzcz1kb3RzIGRhdGEtZG90cz0iJyt4LmlkKyciPsK3wrfCtzwvYnV0dG9uPjwvZGl2Pic7fSkuam9pbignJyk6JzxkaXYgY2xhc3M9ZW1wdHk+56m656m65aaC5Lmf77yM54K55Y+z5LiK6KeSICsg5LiK5LygPC9kaXY+JzsKZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgnLnJvdycpLmZvckVhY2goZnVuY3Rpb24oZWwpe2VsLm9uY2xpY2s9ZnVuY3Rpb24oZSl7aWYoZS50YXJnZXQuZGF0YXNldC5kb3RzKXJldHVybjsKdmFyIHg9aXRlbXMuZmluZChmdW5jdGlvbihpKXtyZXR1cm4gaS5pZD09PWVsLmRhdGFzZXQuaWQ7fSk7CmlmKGVsLmRhdGFzZXQuaWQ9PT0nLi4nKXtmb2xkZXI9Jyc7cmVmcmVzaCgpO31lbHNlIGlmKHgmJnguaXNGb2xkZXIpe2ZvbGRlcj14Lm5hbWU7cmVmcmVzaCgpO30KZWxzZSBpZih4KXtsb2NhdGlvbi5ocmVmPScvYXBpL2RyaXZlLycrZHJpdmUrJy9maWxlLycreC5pZDt9fTt9KTsKZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgnW2RhdGEtZG90c10nKS5mb3JFYWNoKGZ1bmN0aW9uKGIpe2Iub25jbGljaz1mdW5jdGlvbigpe21lbnUoYi5kYXRhc2V0LmRvdHMpO307fSk7fQpmdW5jdGlvbiBzaGVldChidG5zKXt2YXIgcz1kb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnc2hlZXQnKTtkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnc2hlZXRCdG5zJykuaW5uZXJIVE1MPWJ0bnMubWFwKGZ1bmN0aW9uKGIsaSl7cmV0dXJuICc8YnV0dG9uIGRhdGEtaT0iJytpKyciPicrYlswXSsnPC9idXR0b24+Jzt9KS5qb2luKCcnKSsnPGJ1dHRvbiBkYXRhLWk9Ii0xIiBzdHlsZT0iY29sb3I6Izk5OSI+5Y+W5raIPC9idXR0b24+JzsKcy5zdHlsZS5kaXNwbGF5PSdmbGV4JztzLnF1ZXJ5U2VsZWN0b3JBbGwoJ2J1dHRvbicpLmZvckVhY2goZnVuY3Rpb24oZWwpe2VsLm9uY2xpY2s9ZnVuY3Rpb24oKXtzLnN0eWxlLmRpc3BsYXk9J25vbmUnO3ZhciBpPStlbC5kYXRhc2V0Lmk7aWYoaT49MClidG5zW2ldWzFdKCk7fTt9KTt9CmRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdhZGRCdG4nKS5vbmNsaWNrPWZ1bmN0aW9uKCl7c2hlZXQoWwpbJ+S4iuS8oOaWh+S7ticsZnVuY3Rpb24oKXtkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZicpLmNsaWNrKCk7fV0sClsn5paw5bu65paH5Lu25aS5Jyxhc3luYyBmdW5jdGlvbigpe3ZhciBuPXByb21wdCgn5paH5Lu25aS55ZCN56ewJyk7aWYoIW4pcmV0dXJuOwphd2FpdCBmZXRjaCgnL2FwaS9kcml2ZS8nK2RyaXZlKycvZm9sZGVyP25hbWU9JytlbmNvZGVVUklDb21wb25lbnQobikrJyZmb2xkZXI9JytlbmNvZGVVUklDb21wb25lbnQoZm9sZGVyKSx7bWV0aG9kOidQT1NUJ30pO3JlZnJlc2goKTt9XV0pO307CmZ1bmN0aW9uIG1lbnUoaWQpe3ZhciB4PWl0ZW1zLmZpbmQoZnVuY3Rpb24oaSl7cmV0dXJuIGkuaWQ9PT1pZDt9KTtpZigheClyZXR1cm47CnZhciBzPWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdzaGVldCcpOwpkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnc2hlZXRCdG5zJykuaW5uZXJIVE1MPQonPGRpdiBzdHlsZT0iZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtnYXA6MTJweDtwYWRkaW5nOjhweCAyMHB4IDE2cHgiPjxzcGFuIHN0eWxlPSJmb250LXNpemU6NDBweCI+JysoeC5pc0ZvbGRlcj8n8J+TgSc6J/Cfk4QnKSsnPC9zcGFuPjxzcGFuPjxiPicreC5uYW1lLnJlcGxhY2UoLzwvZywnJmx0OycpKyc8L2I+PGJyPjxzbWFsbCBzdHlsZT0iY29sb3I6Izk5OSI+JytmbXREYXRlKHgudGltZSkrJzwvc21hbGw+PC9zcGFuPjwvZGl2PicrCic8ZGl2IHN0eWxlPSJkaXNwbGF5OmZsZXg7Z2FwOjEycHg7cGFkZGluZzowIDE2cHgiPicrCic8YnV0dG9uIGRhdGEtYT0ic2hhcmUiIHN0eWxlPSJmbGV4OjE7YmFja2dyb3VuZDojZjdmN2Y3O2JvcmRlci1yYWRpdXM6MTRweDtwYWRkaW5nOjE4cHggMCI+4oa7PGJyPuWIhuS6qzwvYnV0dG9uPicrCic8YnV0dG9uIGRhdGEtYT0iZmF2IiBzdHlsZT0iZmxleDoxO2JhY2tncm91bmQ6I2Y3ZjdmNztib3JkZXItcmFkaXVzOjE0cHg7cGFkZGluZzoxOHB4IDAiPuKYhjxicj7mlLbol488L2J1dHRvbj4nKwonPGJ1dHRvbiBkYXRhLWE9InJlbmFtZSIgc3R5bGU9ImZsZXg6MTtiYWNrZ3JvdW5kOiNmN2Y3Zjc7Ym9yZGVyLXJhZGl1czoxNHB4O3BhZGRpbmc6MThweCAwIj7inI48YnI+6YeN5ZG95ZCNPC9idXR0b24+PC9kaXY+JysKJzxkaXYgc3R5bGU9Im1hcmdpbjoxNnB4O2JhY2tncm91bmQ6I2Y3ZjdmNztib3JkZXItcmFkaXVzOjE0cHgiPicrCic8YnV0dG9uIGRhdGEtYT0iYWxidW0iIHN0eWxlPSJ0ZXh0LWFsaWduOmxlZnQ7cGFkZGluZzoxNnB4Ij7kv53lrZjliLDnm7jlhow8L2J1dHRvbj4nKwonPGJ1dHRvbiBkYXRhLWE9ImRvd25sb2FkIiBzdHlsZT0idGV4dC1hbGlnbjpsZWZ0O3BhZGRpbmc6MTZweCI+5LiL6L295paH5Lu2PC9idXR0b24+JysKJzxidXR0b24gZGF0YS1hPSJvcGVuIiBzdHlsZT0idGV4dC1hbGlnbjpsZWZ0O3BhZGRpbmc6MTZweCI+55So5YW25a6D5bqU55So5omT5byAPC9idXR0b24+PC9kaXY+JysKJzxkaXYgc3R5bGU9Im1hcmdpbjoxNnB4O2JhY2tncm91bmQ6I2Y3ZjdmNztib3JkZXItcmFkaXVzOjE0cHgiPicrCic8YnV0dG9uIGRhdGEtYT0iaW5mbyIgc3R5bGU9InRleHQtYWxpZ246bGVmdDtwYWRkaW5nOjE2cHgiPuivpue7huS/oeaBrzwvYnV0dG9uPicrCic8YnV0dG9uIGRhdGEtYT0iZGVzYyIgc3R5bGU9InRleHQtYWxpZ246bGVmdDtwYWRkaW5nOjE2cHgiPue8lui+keaPj+i/sDwvYnV0dG9uPicrCic8YnV0dG9uIGRhdGEtYT0iZGVsZXRlIiBzdHlsZT0idGV4dC1hbGlnbjpsZWZ0O3BhZGRpbmc6MTZweDtjb2xvcjojZTMzIj7liKDpmaQ8L2J1dHRvbj48L2Rpdj4nOwpzLnN0eWxlLmRpc3BsYXk9J2ZsZXgnOwpzLnF1ZXJ5U2VsZWN0b3JBbGwoJ2J1dHRvbicpLmZvckVhY2goZnVuY3Rpb24oZWwpe2VsLm9uY2xpY2s9YXN5bmMgZnVuY3Rpb24oKXtzLnN0eWxlLmRpc3BsYXk9J25vbmUnO3ZhciBhY3Q9ZWwuZGF0YXNldC5hOwppZihhY3Q9PT0nc2hhcmUnKXt2YXIgcj1hd2FpdCBmZXRjaCgnL2FwaS9kcml2ZS8nK2RyaXZlKycvc2hhcmUvJytpZCx7bWV0aG9kOidQT1NUJ30pO3ZhciBkPWF3YWl0IHIuanNvbigpOwp2YXIgbGluaz1sb2NhdGlvbi5vcmlnaW4rJy90LycrZC5jb2RlOwpkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnc2hhcmVOYW1lJykudGV4dENvbnRlbnQ9eC5uYW1lOwpkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnc2hhcmVEYXRlJykudGV4dENvbnRlbnQ9Zm10RGF0ZSh4LnRpbWUpOwpkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncGluJykudGV4dENvbnRlbnQ9ZC5waW47CmRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdsaW5rJykudGV4dENvbnRlbnQ9bGluazsKZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3FyJykuc3JjPSdodHRwczovL2FwaS5xcnNlcnZlci5jb20vdjEvY3JlYXRlLXFyLWNvZGUvP3NpemU9NDAweDQwMCZkYXRhPScrZW5jb2RlVVJJQ29tcG9uZW50KGxpbmspOwpkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnY29weUxpbmsnKS5vbmNsaWNrPWZ1bmN0aW9uKCl7bmF2aWdhdG9yLmNsaXBib2FyZCYmbmF2aWdhdG9yLmNsaXBib2FyZC53cml0ZVRleHQobGluaysnIOaPkOWPlueggTonK2QucGluKTthbGVydCgn5bey5aSN5Yi2Jyk7fTsKZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3FyYm94Jykuc3R5bGUuZGlzcGxheT0nZmxleCc7fQplbHNlIGlmKGFjdD09PSdkb3dubG9hZCd8fGFjdD09PSdvcGVuJ3x8YWN0PT09J2FsYnVtJyl7bG9jYXRpb24uaHJlZj0nL2FwaS9kcml2ZS8nK2RyaXZlKycvZmlsZS8nK2lkO30KZWxzZSBpZihhY3Q9PT0ncmVuYW1lJyl7dmFyIG49cHJvbXB0KCfmlrDlkI3np7AnLHgubmFtZSk7aWYobil7YXdhaXQgZmV0Y2goJy9hcGkvZHJpdmUvJytkcml2ZSsnL3JlbmFtZS8nK2lkKyc/bmFtZT0nK2VuY29kZVVSSUNvbXBvbmVudChuKSx7bWV0aG9kOidQT1NUJ30pO3JlZnJlc2goKTt9fQplbHNlIGlmKGFjdD09PSdkZWxldGUnKXthd2FpdCBmZXRjaCgnL2FwaS9kcml2ZS8nK2RyaXZlKycvZGVsZXRlLycraWQse21ldGhvZDonUE9TVCd9KTtyZWZyZXNoKCk7fQplbHNlIGlmKGFjdD09PSdpbmZvJyl7YWxlcnQoeC5uYW1lKydcbicrZm10RGF0ZSh4LnRpbWUpKTt9CmVsc2UgaWYoYWN0PT09J2Zhdicpe2FsZXJ0KCflt7LmlLbol48nKTt9CmVsc2UgaWYoYWN0PT09J2Rlc2MnKXtwcm9tcHQoJ+aPj+i/sCcsJycpO30KfTt9KTt9CmRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdmJykub25jaGFuZ2U9YXN5bmMgZnVuY3Rpb24oZSl7dmFyIHN0PWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdzdCcpOwpmb3IodmFyIGZpbGUgb2YgZS50YXJnZXQuZmlsZXMpe3N0LnRleHRDb250ZW50PSfmraPlnKjkuIrkvKAgJytmaWxlLm5hbWUrJ+KApic7CmF3YWl0IGZldGNoKCcvYXBpL2RyaXZlLycrZHJpdmUrJy91cGxvYWQ/bmFtZT0nK2VuY29kZVVSSUNvbXBvbmVudChmaWxlLm5hbWUpKycmZm9sZGVyPScrZW5jb2RlVVJJQ29tcG9uZW50KGZvbGRlcikse21ldGhvZDonUE9TVCcsYm9keTpmaWxlfSk7fQpzdC50ZXh0Q29udGVudD0nJztyZWZyZXNoKCk7fTsKcmVmcmVzaCgpOwo8L3NjcmlwdD48L2JvZHk+PC9odG1sPgo=','base64').toString('utf8');
const RECEIVER_HTML=Buffer.from('PCFkb2N0eXBlIGh0bWw+PGh0bWwgbGFuZz0iemgtQ04iPjxoZWFkPjxtZXRhIGNoYXJzZXQ9InV0Zi04Ij48bWV0YSBuYW1lPSJ2aWV3cG9ydCIgY29udGVudD0id2lkdGg9ZGV2aWNlLXdpZHRoLGluaXRpYWwtc2NhbGU9MSI+PHRpdGxlPuW6t+aBr+S6kuS8oDwvdGl0bGU+CjxzdHlsZT5ib2R5e2ZvbnQtZmFtaWx5Oi1hcHBsZS1zeXN0ZW0sc2Fucy1zZXJpZjttYXJnaW46MDtiYWNrZ3JvdW5kOiNmNWY1Zjc7Y29sb3I6IzExMTtwYWRkaW5nOjE4cHh9aDF7Zm9udC1zaXplOjIycHh9LnN1Yntjb2xvcjojODg4O2ZvbnQtc2l6ZToxM3B4O21hcmdpbi1ib3R0b206MTZweH0uY2FyZHtiYWNrZ3JvdW5kOiNmZmY7Ym9yZGVyLXJhZGl1czoxOHB4O3BhZGRpbmc6MThweH0uZmlsZXtkaXNwbGF5OmZsZXg7anVzdGlmeS1jb250ZW50OnNwYWNlLWJldHdlZW47YWxpZ24taXRlbXM6Y2VudGVyO3BhZGRpbmc6MTJweCAwO2JvcmRlci1ib3R0b206MXB4IHNvbGlkICNmMGYwZjB9LmZpbGUgYXtjb2xvcjojMDdjMTYwO3RleHQtZGVjb3JhdGlvbjpub25lO2ZvbnQtd2VpZ2h0OjYwMH08L3N0eWxlPjwvaGVhZD4KPGJvZHk+PGgxPuW6t+aBr+S6kuS8oDwvaDE+PGRpdiBjbGFzcz0ic3ViIj7lr7nmlrnliIbkuqvnu5nkvaDnmoTmlofku7bvvIzngrnkuIvovb3kv53lrZjjgII8L2Rpdj48ZGl2IGNsYXNzPSJjYXJkIiBpZD0ibGlzdCI+5Yqg6L295Lit4oCmPC9kaXY+CjxzY3JpcHQ+CnZhciBjb2RlPWxvY2F0aW9uLnBhdGhuYW1lLnNwbGl0KCcvJykuZmlsdGVyKEJvb2xlYW4pLnBvcCgpOwpmdW5jdGlvbiBmbXQobil7cmV0dXJuIG4+MTA0ODU3Nj8obi8xMDQ4NTc2KS50b0ZpeGVkKDEpKycgTUInOk1hdGgubWF4KDEsTWF0aC5yb3VuZChuLzEwMjQpKSsnIEtCJzt9Cihhc3luYyBmdW5jdGlvbigpewppZihzZXNzaW9uU3RvcmFnZS5nZXRJdGVtKCdjbGFpbWVkJykhPT1jb2RlKXsKdmFyIHBpbj1wcm9tcHQoJ+ivt+i+k+WFpeaPkOWPlueggScpO3ZhciByPWF3YWl0IGZldGNoKCcvYXBpL3Jvb20vJytjb2RlKycvY2xhaW0/cGluPScrZW5jb2RlVVJJQ29tcG9uZW50KHBpbnx8JycpLHttZXRob2Q6J1BPU1QnfSk7CmlmKCFyLm9rKXtkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbGlzdCcpLnRleHRDb250ZW50PSfmj5Dlj5bnoIHkuI3lr7nmiJbkuoznu7TnoIHlt7Lnu4/nlKjov4fkuobvvIzor7forqnlr7nmlrnph43mlrDnlJ/miJDjgIInO3JldHVybjt9CnNlc3Npb25TdG9yYWdlLnNldEl0ZW0oJ2NsYWltZWQnLGNvZGUpO30KdmFyIHI9YXdhaXQgZmV0Y2goJy9hcGkvcm9vbS8nK2NvZGUrJy9maWxlcycpO3ZhciBkPWF3YWl0IHIuanNvbigpOwpkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbGlzdCcpLmlubmVySFRNTD1kLmZpbGVzLmxlbmd0aD9kLmZpbGVzLm1hcChmdW5jdGlvbihmKXtyZXR1cm4gJzxkaXYgY2xhc3M9ZmlsZT48c3Bhbj4nK2YubmFtZS5yZXBsYWNlKC88L2csJyZsdDsnKSsnPGJyPjxzbWFsbCBzdHlsZT0iY29sb3I6Izk5OSI+JytmbXQoZi5zaXplKSsnPC9zbWFsbD48L3NwYW4+PGEgaHJlZj0iL2FwaS9yb29tLycrY29kZSsnL2ZpbGUvJytmLmlkKyciPuS4i+i9vTwvYT48L2Rpdj4nO30pLmpvaW4oJycpOifmsqHmnInmlofku7YnOwp9KSgpOwo8L3NjcmlwdD48L2JvZHk+PC9odG1sPgo=','base64').toString('utf8');
const ROOMS={};const CLAIMED={};const DRIVES={};const PINS={};
function handleTransfer(req,res,u){
  if(u.pathname==='/transfer'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(TRANSFER_HTML);return true;}
  if(/^\/t\/[a-z0-9]{4,12}$/.test(u.pathname)){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(RECEIVER_HTML);return true;}
  let dm=u.pathname.match(/^\/api\/drive\/([a-z0-9]{4,20})\/(list|upload|folder)$/);
  if(dm){const id=dm[1];DRIVES[id]=DRIVES[id]||[];
    if(dm[2]==='list'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true,items:DRIVES[id].map(f=>({id:f.id,name:f.name,folder:f.folder,isFolder:!!f.isFolder,time:f.time,size:f.data?f.data.length:0}))}));return true;}
    if(dm[2]==='folder'){DRIVES[id].push({id:crypto.randomBytes(4).toString('hex'),name:(u.searchParams.get('name')||'文件夹').slice(0,60),folder:u.searchParams.get('folder')||'',isFolder:true,time:Date.now()});
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}));return true;}
    const chunks=[];let size=0;
    req.on('data',c=>{size+=c.length;if(size>200*1024*1024)req.destroy();chunks.push(c);});
    req.on('end',()=>{DRIVES[id].push({id:crypto.randomBytes(4).toString('hex'),name:(u.searchParams.get('name')||'file').slice(0,120),folder:u.searchParams.get('folder')||'',time:Date.now(),data:Buffer.concat(chunks)});
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}));});
    return true;}
  dm=u.pathname.match(/^\/api\/drive\/([a-z0-9]{4,20})\/(file|delete|share|rename)\/([a-f0-9]+)$/);
  if(dm){const items=DRIVES[dm[1]]||[];const idx=items.findIndex(x=>x.id===dm[3]);const f=items[idx];
    if(!f){res.writeHead(404);res.end('not found');return true;}
    if(dm[2]==='rename'){f.name=(u.searchParams.get('name')||f.name).slice(0,120);res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}));return true;}
    if(dm[2]==='delete'){items.splice(idx,1);res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}));return true;}
    if(dm[2]==='share'){const code=crypto.randomBytes(4).toString('hex');const pin=String(Math.floor(1000+Math.random()*9000));
      ROOMS[code]=f.isFolder?items.filter(x=>x.folder===f.name&&!x.isFolder).map(x=>({id:crypto.randomBytes(4).toString('hex'),name:x.name,data:x.data})):[{id:crypto.randomBytes(4).toString('hex'),name:f.name,data:f.data}];
      PINS[code]=pin;
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true,code,pin}));return true;}
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':f.data.length,'Content-Disposition':'attachment; filename*=UTF-8\'\''+encodeURIComponent(f.name)});
    res.end(f.data);return true;}
  let cm=u.pathname.match(/^\/api\/room\/([a-z0-9]{4,12})\/claim$/);
  if(cm){if(PINS[cm[1]]&&u.searchParams.get('pin')!==PINS[cm[1]]){res.writeHead(403,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:false,error:'pin'}));return true;}if(CLAIMED[cm[1]]){res.writeHead(410,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:false,error:'used'}));return true;}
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
