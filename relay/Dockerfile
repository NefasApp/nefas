# Only the relay. Build from the root of the repository: docker build -f relay/Dockerfile .
FROM node:24-alpine AS build
WORKDIR /house
COPY . .
RUN npm ci --ignore-scripts --no-audit --no-fund && node tools/build.ts relay

FROM node:24-alpine
WORKDIR /relay
COPY --from=build /house/relay/dist/relay.js ./relay.mjs
USER node
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
CMD ["node", "relay.mjs"]
