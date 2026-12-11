import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";
import {
  AFTER_ONBOARDING_COOKIE,
  AFTER_ONBOARDING_MAX_AGE,
  safeAfterOnboardingPath,
} from "./utils/functions/afterOnboarding";

const isPublicRoute = createRouteMatcher([
  // Links de regalos y de Hacete Amigo: se ven sin cuenta.
  "/canjear(.*)",
  "/hacete-amigo/unirse(.*)",
  "/iniciar-sesion(.*)",
  "/registrarse(.*)",
  "/",
  "/api/clerkWebhook",
  "/api/uploadThing",
  "/anuncios(.*)",
  "/favicon.ico",
  "/privacidad(.*)",
  "/crear",
  "/novedades",
  "/cubito",
  // Juego Cubito Run (public/cubito-run/): el .json de la música no lo
  // excluye el matcher y tiene que verse sin cuenta.
  "/cubito-run(.*)",
  // Entrada al juego (abre con la cuenta si hay sesión) y API del ranking (el
  // server toma el usuario de la sesión). /api/cubito-run/ingreso NO es
  // pública: es el "Ingresar" del juego y exige sesión.
  "/api/cubito-run/jugar",
  "/api/cubito-run/rest(.*)",
  // Juegos en Ciudad Soon (public/juegos-ciudad-soon/): el manifest.json no lo
  // excluye el matcher y tiene que verse sin cuenta.
  "/juegos-ciudad-soon(.*)",
  "/sorteo"
]);

const isPrivateRoute = createRouteMatcher(["/novedades/admin(.*)", "/admin(.*)"]);

// Sólo /admin: /novedades/admin ya resuelve el rol en su propio layout.
const isAdminRoute = createRouteMatcher(["/admin(.*)"]);

export default clerkMiddleware(async (auth, req: NextRequest) => {
  const { userId, sessionClaims, redirectToSignIn } = await auth();

  // Explicitly check private routes first (before public route fallback)
  if (!userId && isPrivateRoute(req)) {
    return redirectToSignIn({ returnBackUrl: req.url });
  }

  // Las rutas de admin exigen el rol, no sólo estar logueado. El backend igual
  // valida el rol en cada query: esto sólo evita mostrar la pantalla.
  if (userId && isAdminRoute(req) && sessionClaims?.metadata?.role !== "admin") {
    return NextResponse.redirect(new URL("/", req.url));
  }

  // For /novedades/:id — allow public access (any path under /novedades that is NOT /admin)
  if (
    !userId &&
    req.nextUrl.pathname.startsWith("/novedades/") &&
    !req.nextUrl.pathname.startsWith("/novedades/admin")
  ) {
    return NextResponse.next();
  }

  // If the user isn't signed in and the route is private, redirect to sign-in
  if (!userId && !isPublicRoute(req)) {
    return redirectToSignIn({ returnBackUrl: req.url });
  }

  // Catch users who do not have `onboardingComplete: true` in their publicMetadata
  // Redirect them to the /onboarding route to complete onboarding
  if (
    userId &&
    !sessionClaims?.metadata?.onboardingComplete &&
    !req.nextUrl.pathname.includes("/onboarding")
  ) {
    const onboardingUrl = new URL("/onboarding", req.url);
    const response = NextResponse.redirect(onboardingUrl);
    // Si venía de un link de regalo o de Hacete Amigo, vuelve ahí al terminar.
    const returnPath = safeAfterOnboardingPath(req.nextUrl.pathname);
    if (returnPath) {
      response.cookies.set(AFTER_ONBOARDING_COOKIE, encodeURIComponent(returnPath), {
        path: "/",
        maxAge: AFTER_ONBOARDING_MAX_AGE,
        sameSite: "lax",
      });
    }
    return response;
  }

  // If the user is logged in and the route is protected, let them view.
  if (userId && !isPublicRoute(req)) {
    return NextResponse.next();
  }
  return NextResponse.next();
});

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/novedades/admin(.*)",
    "/admin(.*)",
    "/grupos(.*)",
    "/perfiles(.*)",
    "/pizarras(.*)",
    "/revistas(.*)",
    "/suscribirse(.*)",
    "/suscripcion(.*)",
    "/packs-publicaciones(.*)",
    "/crear(.*)",
    "/editar(.*)",
  ],
};
