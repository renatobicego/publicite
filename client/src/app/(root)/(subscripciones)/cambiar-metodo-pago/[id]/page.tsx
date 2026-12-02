import { auth } from "@clerk/nextjs/server";
import Details from "./Details";
import { getSubscriptionsOfUser } from "@/services/subscriptionServices";
import ErrorCard from "@/components/ErrorCard";
import ChangePaymentMethodCheckout from "./ChangePaymentMethodCheckout";

export default async function ChangePaymentMethod(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const { sessionClaims } = await auth();
  const subscriptionsOfUser = await getSubscriptionsOfUser(
    sessionClaims?.metadata.mongoId as string
  );

  if ("error" in subscriptionsOfUser || !Array.isArray(subscriptionsOfUser))
    return (
      <ErrorCard
        message={
          "Error al traer los datos de la suscripción actual. Por favor, intente de nuevo."
        }
      />
    );

  const subscription = subscriptionsOfUser.find(
    (subscription) => subscription.mpPreapprovalId === params.id
  );
  // Sin esto la página se rompía al dibujarse en el server (Details leía el plan
  // de una suscripción inexistente): pasa con una suscripción ya dada de baja o
  // con un link viejo.
  if (!subscription?.subscriptionPlan)
    return (
      <ErrorCard message="No encontramos esa suscripción entre las tuyas. Puede que ya se haya dado de baja." />
    );

  // El débito de Hacete Amigo es del grupo: se nombra así para que se entienda qué tarjeta se cambia.
  const title =
    subscription.kind === "friendGroup"
      ? `${subscription.subscriptionPlan.reason} (Hacete Amigo)`
      : subscription.subscriptionPlan.reason;

  return (
    <main className="w-screen min-h-[80vh] flex-col lg:flex-row flex gap-8 lg:gap-4 mb-20">
      <Details title={title} />
      <div
        className="flex items-start bg-white lg:shadow-xl rounded-t-[40px]
      lg:rounded-l-[40px] flex-1 px-4 md:px-8 pt-8 lg:pt-20 2xl:pt-32
      max-lg:shadow-large
      "
      >
        <ChangePaymentMethodCheckout
          subscriptionId={params.id}
          amount={subscription.subscriptionPlan.price}
        />
      </div>
    </main>
  );
}
