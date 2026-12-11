import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Страницы студента «Экзамены» и «История попыток» переехали в «Мои курсы» (страница курса).
  // Точные адреса: /student/exams/attempt/:id остаётся страницей попытки.
  redirects: async () => [
    { source: "/student/exams", destination: "/student/courses", permanent: false },
    { source: "/student/attempts", destination: "/student/courses", permanent: false },
  ],
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
