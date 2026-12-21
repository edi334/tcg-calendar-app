FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
# Created by ./fetch-apk.sh, which has to run before the image is built.
COPY apk/app.apk apk/build.json ./apk/
EXPOSE 3001
CMD ["node", "src/server.js"]
