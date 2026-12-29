FROM node:20-bookworm-slim
RUN sed -i 's/Components: main/Components: main contrib/' /etc/apt/sources.list.d/debian.sources 2>/dev/null; \
    apt-get update && apt-get install -y --no-install-recommends openjdk-17-jre-headless python3 aapt zipalign apksigner google-android-platform-23-installer && rm -rf /var/lib/apt/lists/* && ls /usr/lib/android-sdk/platforms/android-23/android.jar
WORKDIR /app
COPY . .
RUN keytool -genkeypair -keystore pack.keystore -alias pack -keyalg RSA -keysize 2048 -validity 10000 -storepass 123456 -keypass 123456 -dname "CN=Kangxi"
CMD ["node","server.js"]
