# Version web de Flash Fury pour le VPS : build Vite, puis un petit serveur Node (server/server.mjs, sans dépendance)
# qui sert le jeu, donne l'adresse du hub des comptes et tient les tops 10 partagés. Les scores vivent dans /data : monter un volume pour les garder.
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
COPY --from=build /src/dist ./dist
COPY server/server.mjs ./server/server.mjs
RUN mkdir -p /data && chown node:node /data
ENV DIST=/app/dist DATA_DIR=/data PORT=8080
VOLUME /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/api/scores || exit 1
CMD ["node", "server/server.mjs"]
