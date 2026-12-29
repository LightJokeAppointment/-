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

const TRANSFER_HTML=Buffer.from('PCFkb2N0eXBlIGh0bWw+PGh0bWwgbGFuZz0iemgtQ04iPjxoZWFkPjxtZXRhIGNoYXJzZXQ9InV0Zi04Ij48bWV0YSBuYW1lPSJ2aWV3cG9ydCIgY29udGVudD0id2lkdGg9ZGV2aWNlLXdpZHRoLGluaXRpYWwtc2NhbGU9MSI+PHRpdGxlPuW6t+aBr+e9keebmDwvdGl0bGU+CjxzdHlsZT5ib2R5e2ZvbnQtZmFtaWx5Oi1hcHBsZS1zeXN0ZW0sc2Fucy1zZXJpZjttYXJnaW46MDtiYWNrZ3JvdW5kOiNmZmY7Y29sb3I6IzExMTtwYWRkaW5nLWJvdHRvbTo3NnB4fQoudG9we2Rpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7anVzdGlmeS1jb250ZW50OnNwYWNlLWJldHdlZW47cGFkZGluZzoxNnB4IDE4cHggOHB4fWgxe2ZvbnQtc2l6ZToyMHB4O21hcmdpbjowfQouYWRke3dpZHRoOjM4cHg7aGVpZ2h0OjM4cHg7Ym9yZGVyLXJhZGl1czo1MCU7Ym9yZGVyOjEuNXB4IHNvbGlkICMzMzM7YmFja2dyb3VuZDojZmZmO2ZvbnQtc2l6ZToyMnB4O2xpbmUtaGVpZ2h0OjF9Ci5yb3d7ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtwYWRkaW5nOjE0cHggMThweDtib3JkZXItYm90dG9tOjFweCBzb2xpZCAjZjNmM2YzfQouaWNvbnt3aWR0aDo1MnB4O2hlaWdodDo0MHB4O2ZsZXg6bm9uZTttYXJnaW4tcmlnaHQ6MTRweDtkaXNwbGF5OmZsZXg7YWxpZ24taXRlbXM6Y2VudGVyO2p1c3RpZnktY29udGVudDpjZW50ZXI7Zm9udC1zaXplOjM0cHh9Ci5uYW1le2ZvbnQtc2l6ZToxNnB4fS5kYXRle2NvbG9yOiM5OTk7Zm9udC1zaXplOjEzcHg7bWFyZ2luLXRvcDozcHh9LmRvdHN7bWFyZ2luLWxlZnQ6YXV0bztjb2xvcjojYmJiO2JhY2tncm91bmQ6I2Y2ZjZmNjtib3JkZXI6MDtib3JkZXItcmFkaXVzOjk5cHg7cGFkZGluZzoycHggMTJweDtmb250LXNpemU6MTZweH0KLnRhYmJhcntwb3NpdGlvbjpmaXhlZDtsZWZ0OjA7cmlnaHQ6MDtib3R0b206MDtiYWNrZ3JvdW5kOiNmZmY7Ym9yZGVyLXRvcDoxcHggc29saWQgI2VlZTtkaXNwbGF5OmZsZXg7cGFkZGluZzo4cHggMCAxNHB4fQoudGFie2ZsZXg6MTt0ZXh0LWFsaWduOmNlbnRlcjtjb2xvcjojNjY2O2ZvbnQtc2l6ZToxM3B4fS50YWIgYntkaXNwbGF5OmJsb2NrO2ZvbnQtc2l6ZToyMnB4O2ZvbnQtd2VpZ2h0OjQwMH0udGFiLm9ue2NvbG9yOiMyZjdjZjZ9Ci5zaGVldHtwb3NpdGlvbjpmaXhlZDtpbnNldDowO2JhY2tncm91bmQ6cmdiYSgwLDAsMCwuNDUpO2Rpc3BsYXk6bm9uZTthbGlnbi1pdGVtczpmbGV4LWVuZDt6LWluZGV4Ojl9Ci5zaGVldCBkaXZ7YmFja2dyb3VuZDojZmZmO3dpZHRoOjEwMCU7Ym9yZGVyLXJhZGl1czoxOHB4IDE4cHggMCAwO3BhZGRpbmc6MTBweCAwIDI0cHh9Ci5zaGVldCBidXR0b257ZGlzcGxheTpibG9jazt3aWR0aDoxMDAlO3BhZGRpbmc6MTVweDtiYWNrZ3JvdW5kOm5vbmU7Ym9yZGVyOjA7Zm9udC1zaXplOjE2cHg7dGV4dC1hbGlnbjpjZW50ZXJ9CiNxcmJveHtwb3NpdGlvbjpmaXhlZDtpbnNldDowO2JhY2tncm91bmQ6cmdiYSgwLDAsMCwuNSk7ZGlzcGxheTpub25lO2FsaWduLWl0ZW1zOmNlbnRlcjtqdXN0aWZ5LWNvbnRlbnQ6Y2VudGVyO3otaW5kZXg6MTB9CiNxcmJveCBkaXZ7YmFja2dyb3VuZDojZmZmO2JvcmRlci1yYWRpdXM6MThweDtwYWRkaW5nOjIycHg7dGV4dC1hbGlnbjpjZW50ZXI7bWF4LXdpZHRoOjMyMHB4O3dpZHRoOjg2JX0KI3Fye3dpZHRoOjIxMHB4O2hlaWdodDoyMTBweH0jbGlua3t3b3JkLWJyZWFrOmJyZWFrLWFsbDtjb2xvcjojMDdjMTYwO2ZvbnQtc2l6ZToxM3B4O21hcmdpbjoxMHB4IDB9Ci5idG57d2lkdGg6MTAwJTtwYWRkaW5nOjEzcHg7YmFja2dyb3VuZDojMDdjMTYwO2NvbG9yOiNmZmY7Ym9yZGVyOjA7Ym9yZGVyLXJhZGl1czoxMnB4O2ZvbnQtc2l6ZToxNXB4O2ZvbnQtd2VpZ2h0OjYwMH0KLmVtcHR5e2NvbG9yOiM5OTk7dGV4dC1hbGlnbjpjZW50ZXI7cGFkZGluZzo2MHB4IDB9aW5wdXRbdHlwZT1maWxlXXtkaXNwbGF5Om5vbmV9I3N0e3RleHQtYWxpZ246Y2VudGVyO2NvbG9yOiM4ODg7Zm9udC1zaXplOjEzcHg7cGFkZGluZzo4cHh9PC9zdHlsZT48L2hlYWQ+Cjxib2R5Pgo8ZGl2IGNsYXNzPSJ0b3AiPjxoMSBpZD0idGl0bGUiPue9keebmDwvaDE+PGJ1dHRvbiBjbGFzcz0iYWRkIiBpZD0iYWRkQnRuIj4rPC9idXR0b24+PC9kaXY+CjxkaXYgaWQ9InN0Ij48L2Rpdj48ZGl2IGlkPSJsaXN0Ij48L2Rpdj4KPGlucHV0IGlkPSJmIiB0eXBlPSJmaWxlIiBtdWx0aXBsZT4KPGRpdiBjbGFzcz0ic2hlZXQiIGlkPSJzaGVldCI+PGRpdiBpZD0ic2hlZXRCdG5zIj48L2Rpdj48L2Rpdj4KPGRpdiBpZD0icXJib3giPjxkaXY+PGRpdiBzdHlsZT0iZm9udC13ZWlnaHQ6NzAwO2ZvbnQtc2l6ZToxN3B4Ij7liIbkuqvkuoznu7TnoIE8L2Rpdj48ZGl2IHN0eWxlPSJjb2xvcjojODg4O2ZvbnQtc2l6ZToxM3B4O21hcmdpbjo2cHggMCI+5a+55pa55omr56CB5omN6IO955yL5Yiw77yM5Y+q6IO955So5LiA5qyhPC9kaXY+PGltZyBpZD0icXIiPjxkaXYgaWQ9ImxpbmsiPjwvZGl2PjxidXR0b24gY2xhc3M9ImJ0biIgb25jbGljaz0iZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3FyYm94Jykuc3R5bGUuZGlzcGxheT0nbm9uZSciPuWFs+mXrTwvYnV0dG9uPjwvZGl2PjwvZGl2Pgo8ZGl2IGNsYXNzPSJ0YWJiYXIiPjxkaXYgY2xhc3M9InRhYiI+PGI+4oyCPC9iPummlumhtTwvZGl2PjxkaXYgY2xhc3M9InRhYiBvbiI+PGI+4piBPC9iPue9keebmDwvZGl2PjxkaXYgY2xhc3M9InRhYiI+PGI+8J+RpDwvYj7miJHnmoQ8L2Rpdj48L2Rpdj4KPHNjcmlwdD4KdmFyIGRyaXZlPWxvY2FsU3RvcmFnZS5nZXRJdGVtKCdreF9kcml2ZScpOwppZighZHJpdmUpe2RyaXZlPU1hdGgucmFuZG9tKCkudG9TdHJpbmcoMzYpLnNsaWNlKDIsMTIpO2xvY2FsU3RvcmFnZS5zZXRJdGVtKCdreF9kcml2ZScsZHJpdmUpO30KdmFyIGZvbGRlcj0nJywgaXRlbXM9W107CmZ1bmN0aW9uIGZtdERhdGUodCl7dmFyIGQ9bmV3IERhdGUodCk7cmV0dXJuIGQuZ2V0RnVsbFllYXIoKSsnLScrU3RyaW5nKGQuZ2V0TW9udGgoKSsxKS5wYWRTdGFydCgyLCcwJykrJy0nK1N0cmluZyhkLmdldERhdGUoKSkucGFkU3RhcnQoMiwnMCcpKycgJytTdHJpbmcoZC5nZXRIb3VycygpKS5wYWRTdGFydCgyLCcwJykrJzonK1N0cmluZyhkLmdldE1pbnV0ZXMoKSkucGFkU3RhcnQoMiwnMCcpKyc6JytTdHJpbmcoZC5nZXRTZWNvbmRzKCkpLnBhZFN0YXJ0KDIsJzAnKTt9CmFzeW5jIGZ1bmN0aW9uIHJlZnJlc2goKXt2YXIgcj1hd2FpdCBmZXRjaCgnL2FwaS9kcml2ZS8nK2RyaXZlKycvbGlzdCcpO3ZhciBkPWF3YWl0IHIuanNvbigpO2l0ZW1zPWQuaXRlbXM7CmRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCd0aXRsZScpLnRleHRDb250ZW50PWZvbGRlcnx8J+e9keebmCc7CnZhciByb3dzPWl0ZW1zLmZpbHRlcihmdW5jdGlvbih4KXtyZXR1cm4geC5mb2xkZXI9PT1mb2xkZXI7fSk7CmlmKGZvbGRlcilyb3dzPVt7aWQ6Jy4uJyxuYW1lOifov5Tlm57kuIrkuIDnuqcnLGlzRm9sZGVyOnRydWUsdGltZTpEYXRlLm5vdygpfV0uY29uY2F0KHJvd3MpOwpkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbGlzdCcpLmlubmVySFRNTD1yb3dzLmxlbmd0aD9yb3dzLm1hcChmdW5jdGlvbih4KXsKcmV0dXJuICc8ZGl2IGNsYXNzPXJvdyBkYXRhLWlkPSInK3guaWQrJyI+PGRpdiBjbGFzcz1pY29uPicrKHguaXNGb2xkZXI/J/Cfk4EnOifwn5OEJykrJzwvZGl2PjxkaXY+PGRpdiBjbGFzcz1uYW1lPicreC5uYW1lLnJlcGxhY2UoLzwvZywnJmx0OycpKyc8L2Rpdj48ZGl2IGNsYXNzPWRhdGU+JytmbXREYXRlKHgudGltZSkrJzwvZGl2PjwvZGl2PjxidXR0b24gY2xhc3M9ZG90cyBkYXRhLWRvdHM9IicreC5pZCsnIj7Ct8K3wrc8L2J1dHRvbj48L2Rpdj4nO30pLmpvaW4oJycpOic8ZGl2IGNsYXNzPWVtcHR5PuepuuepuuWmguS5n++8jOeCueWPs+S4iuinkiArIOS4iuS8oDwvZGl2Pic7CmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJy5yb3cnKS5mb3JFYWNoKGZ1bmN0aW9uKGVsKXtlbC5vbmNsaWNrPWZ1bmN0aW9uKGUpe2lmKGUudGFyZ2V0LmRhdGFzZXQuZG90cylyZXR1cm47CnZhciB4PWl0ZW1zLmZpbmQoZnVuY3Rpb24oaSl7cmV0dXJuIGkuaWQ9PT1lbC5kYXRhc2V0LmlkO30pOwppZihlbC5kYXRhc2V0LmlkPT09Jy4uJyl7Zm9sZGVyPScnO3JlZnJlc2goKTt9ZWxzZSBpZih4JiZ4LmlzRm9sZGVyKXtmb2xkZXI9eC5uYW1lO3JlZnJlc2goKTt9CmVsc2UgaWYoeCl7bG9jYXRpb24uaHJlZj0nL2FwaS9kcml2ZS8nK2RyaXZlKycvZmlsZS8nK3guaWQ7fX07fSk7CmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJ1tkYXRhLWRvdHNdJykuZm9yRWFjaChmdW5jdGlvbihiKXtiLm9uY2xpY2s9ZnVuY3Rpb24oKXttZW51KGIuZGF0YXNldC5kb3RzKTt9O30pO30KZnVuY3Rpb24gc2hlZXQoYnRucyl7dmFyIHM9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3NoZWV0Jyk7ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3NoZWV0QnRucycpLmlubmVySFRNTD1idG5zLm1hcChmdW5jdGlvbihiLGkpe3JldHVybiAnPGJ1dHRvbiBkYXRhLWk9IicraSsnIj4nK2JbMF0rJzwvYnV0dG9uPic7fSkuam9pbignJykrJzxidXR0b24gZGF0YS1pPSItMSIgc3R5bGU9ImNvbG9yOiM5OTkiPuWPlua2iDwvYnV0dG9uPic7CnMuc3R5bGUuZGlzcGxheT0nZmxleCc7cy5xdWVyeVNlbGVjdG9yQWxsKCdidXR0b24nKS5mb3JFYWNoKGZ1bmN0aW9uKGVsKXtlbC5vbmNsaWNrPWZ1bmN0aW9uKCl7cy5zdHlsZS5kaXNwbGF5PSdub25lJzt2YXIgaT0rZWwuZGF0YXNldC5pO2lmKGk+PTApYnRuc1tpXVsxXSgpO307fSk7fQpkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYWRkQnRuJykub25jbGljaz1mdW5jdGlvbigpe3NoZWV0KFsKWyfkuIrkvKDmlofku7YnLGZ1bmN0aW9uKCl7ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2YnKS5jbGljaygpO31dLApbJ+aWsOW7uuaWh+S7tuWkuScsYXN5bmMgZnVuY3Rpb24oKXt2YXIgbj1wcm9tcHQoJ+aWh+S7tuWkueWQjeensCcpO2lmKCFuKXJldHVybjsKYXdhaXQgZmV0Y2goJy9hcGkvZHJpdmUvJytkcml2ZSsnL2ZvbGRlcj9uYW1lPScrZW5jb2RlVVJJQ29tcG9uZW50KG4pKycmZm9sZGVyPScrZW5jb2RlVVJJQ29tcG9uZW50KGZvbGRlcikse21ldGhvZDonUE9TVCd9KTtyZWZyZXNoKCk7fV1dKTt9OwpmdW5jdGlvbiBtZW51KGlkKXt2YXIgeD1pdGVtcy5maW5kKGZ1bmN0aW9uKGkpe3JldHVybiBpLmlkPT09aWQ7fSk7aWYoIXgpcmV0dXJuOwp2YXIgYnRucz1bXTsKaWYoIXguaXNGb2xkZXIpe2J0bnMucHVzaChbJ+WIhuS6q++8iOeUn+aIkOS4gOasoeaAp+S6jOe7tOegge+8iScsYXN5bmMgZnVuY3Rpb24oKXsKdmFyIHI9YXdhaXQgZmV0Y2goJy9hcGkvZHJpdmUvJytkcml2ZSsnL3NoYXJlLycraWQse21ldGhvZDonUE9TVCd9KTt2YXIgZD1hd2FpdCByLmpzb24oKTsKdmFyIGxpbms9bG9jYXRpb24ub3JpZ2luKycvdC8nK2QuY29kZTsKZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2xpbmsnKS50ZXh0Q29udGVudD1saW5rOwpkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncXInKS5zcmM9J2h0dHBzOi8vYXBpLnFyc2VydmVyLmNvbS92MS9jcmVhdGUtcXItY29kZS8/c2l6ZT00MDB4NDAwJmRhdGE9JytlbmNvZGVVUklDb21wb25lbnQobGluayk7CmRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdxcmJveCcpLnN0eWxlLmRpc3BsYXk9J2ZsZXgnO31dKTsKYnRucy5wdXNoKFsn5LiL6L29JyxmdW5jdGlvbigpe2xvY2F0aW9uLmhyZWY9Jy9hcGkvZHJpdmUvJytkcml2ZSsnL2ZpbGUvJytpZDt9XSk7fQpidG5zLnB1c2goWyfliKDpmaQnLGFzeW5jIGZ1bmN0aW9uKCl7YXdhaXQgZmV0Y2goJy9hcGkvZHJpdmUvJytkcml2ZSsnL2RlbGV0ZS8nK2lkLHttZXRob2Q6J1BPU1QnfSk7cmVmcmVzaCgpO31dKTsKc2hlZXQoYnRucyk7fQpkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZicpLm9uY2hhbmdlPWFzeW5jIGZ1bmN0aW9uKGUpe3ZhciBzdD1kb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnc3QnKTsKZm9yKHZhciBmaWxlIG9mIGUudGFyZ2V0LmZpbGVzKXtzdC50ZXh0Q29udGVudD0n5q2j5Zyo5LiK5LygICcrZmlsZS5uYW1lKyfigKYnOwphd2FpdCBmZXRjaCgnL2FwaS9kcml2ZS8nK2RyaXZlKycvdXBsb2FkP25hbWU9JytlbmNvZGVVUklDb21wb25lbnQoZmlsZS5uYW1lKSsnJmZvbGRlcj0nK2VuY29kZVVSSUNvbXBvbmVudChmb2xkZXIpLHttZXRob2Q6J1BPU1QnLGJvZHk6ZmlsZX0pO30Kc3QudGV4dENvbnRlbnQ9Jyc7cmVmcmVzaCgpO307CnJlZnJlc2goKTsKPC9zY3JpcHQ+PC9ib2R5PjwvaHRtbD4K','base64').toString('utf8');
const RECEIVER_HTML=Buffer.from('PCFkb2N0eXBlIGh0bWw+PGh0bWwgbGFuZz0iemgtQ04iPjxoZWFkPjxtZXRhIGNoYXJzZXQ9InV0Zi04Ij48bWV0YSBuYW1lPSJ2aWV3cG9ydCIgY29udGVudD0id2lkdGg9ZGV2aWNlLXdpZHRoLGluaXRpYWwtc2NhbGU9MSI+PHRpdGxlPuW6t+aBr+S6kuS8oDwvdGl0bGU+CjxzdHlsZT5ib2R5e2ZvbnQtZmFtaWx5Oi1hcHBsZS1zeXN0ZW0sc2Fucy1zZXJpZjttYXJnaW46MDtiYWNrZ3JvdW5kOiNmNWY1Zjc7Y29sb3I6IzExMTtwYWRkaW5nOjE4cHh9aDF7Zm9udC1zaXplOjIycHh9LnN1Yntjb2xvcjojODg4O2ZvbnQtc2l6ZToxM3B4O21hcmdpbi1ib3R0b206MTZweH0uY2FyZHtiYWNrZ3JvdW5kOiNmZmY7Ym9yZGVyLXJhZGl1czoxOHB4O3BhZGRpbmc6MThweH0uZmlsZXtkaXNwbGF5OmZsZXg7anVzdGlmeS1jb250ZW50OnNwYWNlLWJldHdlZW47YWxpZ24taXRlbXM6Y2VudGVyO3BhZGRpbmc6MTJweCAwO2JvcmRlci1ib3R0b206MXB4IHNvbGlkICNmMGYwZjB9LmZpbGUgYXtjb2xvcjojMDdjMTYwO3RleHQtZGVjb3JhdGlvbjpub25lO2ZvbnQtd2VpZ2h0OjYwMH08L3N0eWxlPjwvaGVhZD4KPGJvZHk+PGgxPuW6t+aBr+S6kuS8oDwvaDE+PGRpdiBjbGFzcz0ic3ViIj7lr7nmlrnliIbkuqvnu5nkvaDnmoTmlofku7bvvIzngrnkuIvovb3kv53lrZjjgII8L2Rpdj48ZGl2IGNsYXNzPSJjYXJkIiBpZD0ibGlzdCI+5Yqg6L295Lit4oCmPC9kaXY+CjxzY3JpcHQ+CnZhciBjb2RlPWxvY2F0aW9uLnBhdGhuYW1lLnNwbGl0KCcvJykuZmlsdGVyKEJvb2xlYW4pLnBvcCgpOwpmdW5jdGlvbiBmbXQobil7cmV0dXJuIG4+MTA0ODU3Nj8obi8xMDQ4NTc2KS50b0ZpeGVkKDEpKycgTUInOk1hdGgubWF4KDEsTWF0aC5yb3VuZChuLzEwMjQpKSsnIEtCJzt9Cihhc3luYyBmdW5jdGlvbigpewppZihzZXNzaW9uU3RvcmFnZS5nZXRJdGVtKCdjbGFpbWVkJykhPT1jb2RlKXsKdmFyIHI9YXdhaXQgZmV0Y2goJy9hcGkvcm9vbS8nK2NvZGUrJy9jbGFpbScse21ldGhvZDonUE9TVCd9KTsKaWYoIXIub2spe2RvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdsaXN0JykudGV4dENvbnRlbnQ9J+i/meS4quS6jOe7tOeggeW3sue7j+eUqOi/h+S6hu+8jOivt+iuqeWvueaWuemHjeaWsOeUn+aIkOOAgic7cmV0dXJuO30Kc2Vzc2lvblN0b3JhZ2Uuc2V0SXRlbSgnY2xhaW1lZCcsY29kZSk7fQp2YXIgcj1hd2FpdCBmZXRjaCgnL2FwaS9yb29tLycrY29kZSsnL2ZpbGVzJyk7dmFyIGQ9YXdhaXQgci5qc29uKCk7CmRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdsaXN0JykuaW5uZXJIVE1MPWQuZmlsZXMubGVuZ3RoP2QuZmlsZXMubWFwKGZ1bmN0aW9uKGYpe3JldHVybiAnPGRpdiBjbGFzcz1maWxlPjxzcGFuPicrZi5uYW1lLnJlcGxhY2UoLzwvZywnJmx0OycpKyc8YnI+PHNtYWxsIHN0eWxlPSJjb2xvcjojOTk5Ij4nK2ZtdChmLnNpemUpKyc8L3NtYWxsPjwvc3Bhbj48YSBocmVmPSIvYXBpL3Jvb20vJytjb2RlKycvZmlsZS8nK2YuaWQrJyI+5LiL6L29PC9hPjwvZGl2Pic7fSkuam9pbignJyk6J+ayoeacieaWh+S7tic7Cn0pKCk7Cjwvc2NyaXB0PjwvYm9keT48L2h0bWw+Cg==','base64').toString('utf8');
const ROOMS={};const CLAIMED={};const DRIVES={};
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
  dm=u.pathname.match(/^\/api\/drive\/([a-z0-9]{4,20})\/(file|delete|share)\/([a-f0-9]+)$/);
  if(dm){const items=DRIVES[dm[1]]||[];const idx=items.findIndex(x=>x.id===dm[3]);const f=items[idx];
    if(!f){res.writeHead(404);res.end('not found');return true;}
    if(dm[2]==='delete'){items.splice(idx,1);res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}));return true;}
    if(dm[2]==='share'){const code=crypto.randomBytes(4).toString('hex');ROOMS[code]=[{id:crypto.randomBytes(4).toString('hex'),name:f.name,data:f.data}];
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true,code}));return true;}
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':f.data.length,'Content-Disposition':'attachment; filename*=UTF-8\'\''+encodeURIComponent(f.name)});
    res.end(f.data);return true;}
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
