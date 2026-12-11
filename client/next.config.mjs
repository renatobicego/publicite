/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverActions: {
      // La generación contextual de imágenes envía imágenes de referencia en
      // base64 como payload del server action; el límite por defecto (1 MB) no
      // alcanza para una imagen de 1024x1024. Damos margen para varias referencias.
      bodySizeLimit: "10mb",
    },
  },
  async redirects() {
    return [
      {
        // Entrada al juego: /api/cubito-run/jugar le pasa la cuenta de Soon si
        // hay sesión y abre /cubito-run/index.html (el juego usa rutas
        // relativas: tiene que abrirse ahí, no desde /cubito-run).
        source: "/cubito-run",
        destination: "/api/cubito-run/jugar",
        permanent: false,
      },
      {
        // Juegos en Ciudad Soon: HTML estático con rutas relativas, se abre
        // desde su carpeta. También cubre el "./" que cachea su service worker
        // y el start_url del manifest (Next saca la barra final y cae acá).
        source: "/juegos-ciudad-soon",
        destination: "/juegos-ciudad-soon/index.html",
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "Permissions-Policy",
            value: "geolocation=*",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
