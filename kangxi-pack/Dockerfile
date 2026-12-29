FROM node:20-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openjdk-17-jre-headless python3 aapt zipalign apksigner ca-certificates && rm -rf /var/lib/apt/lists/* \
 && python3 -c "import urllib.request,zipfile,io; d=urllib.request.urlopen('https://dl.google.com/android/repository/platform-23_r03.zip').read(); z=zipfile.ZipFile(io.BytesIO(d)); n=[x for x in z.namelist() if x.endswith('/android.jar')][0]; open('/opt/android.jar','wb').write(z.read(n))"
ENV ANDROID_JAR=/opt/android.jar
WORKDIR /app
COPY . .
RUN keytool -genkeypair -keystore pack.keystore -alias pack -keyalg RSA -keysize 2048 -validity 10000 -storepass 123456 -keypass 123456 -dname "CN=Kangxi"
CMD ["node","server.js"]
