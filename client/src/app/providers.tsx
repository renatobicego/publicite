// app/providers.tsx
"use client";

import { NextUIProvider } from "@nextui-org/react";
import { ProgressProvider, useRouter } from "@bprogress/next/app";
import { useEffect, useState } from "react";

// useRouter de bprogress debe usarse dentro del ProgressProvider
function NextUIWithRouter({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  // "aria": la validación la hace Formik/yup. Con "native" (el default de
  // NextUI), un campo marcado inválido queda con setCustomValidity y el
  // navegador bloquea el próximo submit aunque ya se haya corregido, así que
  // Formik nunca vuelve a validar (y en Select/Autocomplete el bloqueo no se ve).
  return (
    <NextUIProvider navigate={router.push} validationBehavior="aria">
      {children}
    </NextUIProvider>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [isClient, setIsClient] = useState(false);
  useEffect(() => {
    setIsClient(true);
  }, []);

  return isClient ? (
    <ProgressProvider
      height="4px"
      color="#F0931A"
      options={{ showSpinner: true }}
      shallowRouting
    >
      <NextUIWithRouter>{children}</NextUIWithRouter>
    </ProgressProvider>
  ) : (
    <></>
  );
}
