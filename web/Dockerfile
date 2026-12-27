# nefas.app with its relay. Build from the root of the repository: docker build -f web/Dockerfile .
FROM node:24-alpine AS build
WORKDIR /house
COPY . .
RUN npm ci --ignore-scripts --no-audit --no-fund && node tools/web.ts

FROM node:24-alpine
WORKDIR /site
COPY --from=build /house/web/dist ./
USER node
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
CMD ["node", "server.js"]
