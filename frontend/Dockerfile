FROM node:22-bookworm-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM nginx:stable-alpine

# PORT is substituted into `listen` at container start (Railway also injects PORT).
# BACKEND_UPSTREAM is the Railway private address of the backend service; override
# it in Railway service variables, e.g. http://backend.railway.internal:3000
# (or http://${{backend.RAILWAY_PRIVATE_DOMAIN}}:${{backend.PORT}}).
ENV PORT=8080 \
    BACKEND_UPSTREAM=http://backend.railway.internal:3000 \
    NGINX_ENVSUBST_FILTER="^(BACKEND_UPSTREAM|PORT)$"

COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080
