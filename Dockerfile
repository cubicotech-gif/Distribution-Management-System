# Build:  docker build -t zarie-dms .
# Run:    docker run -p 3000:3000 zarie-dms
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Add --build-arg FULL_DEMO=1 to build the full (non-core) demo.
ARG FULL_DEMO=
ENV NEXT_PUBLIC_FULL_DEMO=$FULL_DEMO
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
