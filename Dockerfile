FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force && install -d -o node -g node /data
COPY src ./src
COPY public ./public
USER node
EXPOSE 3000
CMD ["node", "src/server.ts"]
