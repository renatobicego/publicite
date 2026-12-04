import NextImage from "next/image";
import { CUBITO_RUN } from "@/utils/data/urls";

/**
 * Sección del juego Cubito Run en el home: una imagen con link al juego, que se
 * abre en su propia página (`/cubito-run`). Ver AGENTS.md › Juego Cubito Run.
 *
 * La imagen está en `public/cubito-run-banner.jpg`, fuera de `public/cubito-run/`
 * (esa carpeta se reemplaza entera con cada versión del juego).
 */
const HomeCubitoRunSection = () => {
  return (
    <section className="flex w-full flex-col gap-4 lg:gap-6 3xl:gap-8">
      <h2>Jugá Cubito Run</h2>

      {/* <a> y no <Link>: /cubito-run redirige a una ruta de API y termina en un HTML estático. */}
      <a
        href={CUBITO_RUN}
        aria-label="Jugar a Cubito Run"
        className="block w-full max-w-5xl self-center overflow-hidden rounded-xl transition-opacity hover:opacity-90"
      >
        <NextImage
          src="/cubito-run-banner.jpg"
          alt="Cubito Run: ¿llegás al nivel 100? Jugá gratis en Soonpublicité"
          width={1600}
          height={900}
          sizes="(max-width: 1024px) 100vw, 1024px"
          className="h-auto w-full"
        />
      </a>
    </section>
  );
};

export default HomeCubitoRunSection;
