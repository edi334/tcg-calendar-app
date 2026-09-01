FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .

RUN npx expo export -p web

# Neither EXPO_PUBLIC_API_URL nor EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID are baked
# in at build time — nothing here needs a --build-arg. Both are injected at
# container startup instead, from a ConfigMap and a Secret respectively (see
# docker-entrypoint.d/40-runtime-config.sh and src/config/runtimeConfig.ts),
# so one image works against any environment without a rebuild.
RUN node -e "\
  const fs = require('fs'); \
  const p = 'dist/index.html'; \
  const html = fs.readFileSync(p, 'utf8'); \
  const inject = '<script>window.__RUNTIME_CONFIG__={apiUrl:\"\${EXPO_PUBLIC_API_URL}\",googleWebClientId:\"\${EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID}\"};</script></head>'; \
  fs.writeFileSync(p, html.replace('</head>', inject)); \
"

FROM nginx:1.27-alpine
RUN apk add --no-cache gettext
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY docker-entrypoint.d/40-runtime-config.sh /docker-entrypoint.d/40-runtime-config.sh
RUN chmod +x /docker-entrypoint.d/40-runtime-config.sh
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
