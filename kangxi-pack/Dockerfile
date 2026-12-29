FROM node:20-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openjdk-17-jre-headless python3 aapt zipalign apksigner android-sdk-platform-23 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
RUN keytool -genkeypair -keystore pack.keystore -alias pack -keyalg RSA -keysize 2048 -validity 10000 -storepass 123456 -keypass 123456 -dname "CN=Kangxi"
CMD ["node","server.js"]
