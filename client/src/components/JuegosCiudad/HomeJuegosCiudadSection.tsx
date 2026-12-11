import NextImage from "next/image";
import { JUEGOS_CIUDAD_SOON } from "@/utils/data/urls";

/**
 * Sección de Juegos en Ciudad Soon (juegos de ingenio) en el home: una imagen
 * con link al juego, que se abre en su propia página (`/juegos-ciudad-soon`).
 * Ver AGENTS.md › Juegos en Ciudad Soon.
 *
 * Las imágenes están en `public/juegos-ciudad-banner*.jpg`, fuera de
 * `public/juegos-ciudad-soon/` (esa carpeta se reemplaza entera con cada versión).
 * Hay una apaisada (desde md) y una vertical (celular).
 */
const ALT = "Juegos de ingenio: 51 juegos gratis en Soonpublicité";

const HomeJuegosCiudadSection = () => {
  return (
    <section className="flex w-full flex-col gap-4 lg:gap-6 3xl:gap-8">
      <h2>Juegos de ingenio</h2>

      {/* <a> y no <Link>: /juegos-ciudad-soon redirige a un HTML estático. */}
      <a
        href={JUEGOS_CIUDAD_SOON}
        aria-label="Jugar a los juegos de ingenio de Ciudad Soon"
        className="block w-full max-w-5xl self-center overflow-hidden rounded-xl transition-opacity hover:opacity-90"
      >
        <NextImage
          src="/juegos-ciudad-banner.jpg"
          alt={ALT}
          width={1670}
          height={941}
          sizes="(max-width: 1024px) 100vw, 1024px"
          className="hidden h-auto w-full md:block"
        />
        <NextImage
          src="/juegos-ciudad-banner-mobile.jpg"
          alt={ALT}
          width={1055}
          height={1491}
          sizes="100vw"
          className="h-auto w-full md:hidden"
        />
      </a>
    </section>
  );
};

export default HomeJuegosCiudadSection;
