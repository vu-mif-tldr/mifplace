# The load server of MP-66 in a container with the CPU and memory of the production VM:
# `npm run load -- <scenario> --docker` builds and runs it (tools/src/load/run.ts,
# docs/load-test.md). Not the production image: it has the tools workspace and its dev
# dependencies, but the backend is built and run the same way.
ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY db/package.json db/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY tools/package.json tools/
# --ignore-scripts as in the production Dockerfile: better-sqlite3 comes prebuilt
RUN npm ci --ignore-scripts
COPY tsconfig.base.json ./
COPY shared shared
COPY db db
COPY backend backend
COPY tools tools
RUN npm run build -w shared -w db -w backend
ENV NODE_ENV=production
WORKDIR /app/tools
CMD ["node", "--import", "tsx", "src/load/server.ts"]
