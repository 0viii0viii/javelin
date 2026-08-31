import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { fileURLToPath, URL as NodeURL } from "node:url";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;
// @ts-expect-error process is a nodejs global
const isWeb = !!process.env.VITE_WEB; // 웹(PWA) 배포용 빌드인지
// @ts-expect-error process is a nodejs global
const devPort = Number(process.env.DEV_PORT) || 1420;

// GitHub Pages 프로젝트 사이트는 /<repo>/ 아래에 놓인다.
// 데스크톱(Tauri)은 루트에서 서빙되므로 웹 빌드일 때만 base 를 바꾼다.
const base = isWeb ? "/javelin/" : "/";

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [
    react(),
    tailwindcss(),
    // PWA 는 웹 빌드에만 붙인다 (데스크톱 앱에 서비스워커는 불필요하고 캐시가 꼬인다)
    ...(isWeb
      ? [
          VitePWA({
            registerType: "autoUpdate",
            // 등록은 src/lib/pwa.ts 에서 직접 한다 (업데이트 확인·새로고침까지 다루려고)
            injectRegister: null,
            includeAssets: ["icon-192.png", "icon-512.png", "icon-512-maskable.png", "favicon.png"],
            manifest: {
              name: "Javelin",
              short_name: "Javelin",
              description: "업무·일상을 나눠 적는 할 일 · 일정 · 개인정보",
              lang: "ko",
              start_url: base,
              scope: base,
              display: "standalone",
              background_color: "#ffffff",
              theme_color: "#ffffff",
              icons: [
                { src: "icon-192.png", sizes: "192x192", type: "image/png" },
                { src: "icon-512.png", sizes: "512x512", type: "image/png" },
                {
                  // maskable 은 OS 가 제 모양대로 잘라낸다 — 둥근 판을 주면 모서리가 두 번 깎인다.
                  // 그래서 이것만 꽉 채운 판을 따로 쓴다.
                  src: "icon-512-maskable.png",
                  sizes: "512x512",
                  type: "image/png",
                  purpose: "maskable",
                },
              ],
            },
            workbox: {
              // 앱 껍데기만 캐시한다. 데이터는 항상 Supabase 에서 새로 받는다(오프라인 미지원).
              globPatterns: ["**/*.{js,css,html,png,svg,woff2}"],
              navigateFallbackDenylist: [/^\/api/],
              runtimeCaching: [
                {
                  urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\//,
                  handler: "CacheFirst",
                  options: { cacheName: "fonts", expiration: { maxEntries: 20 } },
                },
                {
                  urlPattern: /^https:\/\/cdn\.jsdelivr\.net\//,
                  handler: "CacheFirst",
                  options: { cacheName: "cdn", expiration: { maxEntries: 20 } },
                },
              ],
            },
          }),
        ]
      : []),
  ],

  base,

  resolve: {
    alias: { "@": fileURLToPath(new NodeURL("./src", import.meta.url)) },
  },

  // 알람 창(alarm.html)·빠른 추가 창(quick.html)은 데스크톱 전용이라 웹 빌드에서는 뺀다.
  build: {
    rollupOptions: {
      input: isWeb
        ? { main: fileURLToPath(new URL("./index.html", import.meta.url)) }
        : {
            main: fileURLToPath(new URL("./index.html", import.meta.url)),
            alarm: fileURLToPath(new URL("./alarm.html", import.meta.url)),
            quick: fileURLToPath(new URL("./quick.html", import.meta.url)),
          },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. 포트가 밀리면 Tauri 는 devUrl 이 어긋나 빈 창이 뜬다. 그래서 strictPort 는 여기서
  //    켜지 않고 beforeDevCommand 가 `--strictPort` 로 준다 — 데스크톱만 고정, 브라우저 dev 는
  //    비는 포트로 알아서 올라간다(워크트리를 여러 개 동시에 볼 때).
  server: {
    port: devPort,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
