FROM mcr.microsoft.com/playwright:v1.49.1-noble
WORKDIR /app/testing
COPY testing/package.json ./
RUN npm install --no-audit --no-fund
COPY testing/ ./
RUN mkdir -p /app/testing/evidence /app/testing/reports
EXPOSE 4020
CMD ["npx", "tsx", "server.ts"]
