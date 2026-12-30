FROM node:22-bookworm-slim AS builder

RUN apt-get update \
	&& apt-get install -y --no-install-recommends git ca-certificates \
	&& rm -rf /var/lib/apt/lists/*

WORKDIR /app

ARG REPO_URL=https://github.com/Cvbokaro-in/school-practice-platform.git
ARG BRANCH=main
ARG CACHEBUST=1

# CACHEBUST forces Docker to re-run this layer and fetch the latest commit
RUN echo "Cache bust: ${CACHEBUST}" \
	&& git clone --depth 1 --branch "${BRANCH}" "${REPO_URL}" .

# The lockfile is written by npm 11; npm 10 (bundled with Node 22) rejects it in npm ci.
RUN npm install -g npm@11 --no-audit --no-fund
RUN npm ci --prefix webapp --no-audit --no-fund

ARG SUPABASE_URL=
ARG SUPABASE_ANON_KEY=
ARG NEXT_PUBLIC_SUPABASE_URL=${SUPABASE_URL}
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY=${SUPABASE_ANON_KEY}
ARG NEXT_PUBLIC_REVISION_STORAGE_BUCKET=
ARG NEXT_PUBLIC_REVISION_BUCKET=

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
ENV SUPABASE_URL=$SUPABASE_URL
ENV SUPABASE_ANON_KEY=$SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_REVISION_STORAGE_BUCKET=$NEXT_PUBLIC_REVISION_STORAGE_BUCKET
ENV NEXT_PUBLIC_REVISION_BUCKET=$NEXT_PUBLIC_REVISION_BUCKET

RUN npm run build --prefix webapp


FROM node:22-bookworm-slim AS runner

RUN apt-get update \
	&& apt-get install -y --no-install-recommends ca-certificates curl bash \
	&& rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

WORKDIR /app

COPY --from=builder /app/webapp ./webapp
COPY --from=builder /app/start.sh ./start.sh
RUN chmod +x ./start.sh \
	&& sed -i 's/\r$//' ./start.sh

EXPOSE 3000

CMD ["bash", "/app/start.sh", "--no-build"]
