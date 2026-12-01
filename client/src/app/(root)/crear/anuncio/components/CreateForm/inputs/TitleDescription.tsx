import { CustomInput, CustomTextarea } from "@/components/inputs/CustomInputs";
import { GoodPostValues, ServicePostValues } from "@/types/postTypes";
import { Field, FormikErrors } from "formik";
import { memo } from "react";

const TitleDescription = ({
  errors,
  setFieldValue,
  isAdSpace = false,
  only,
}: {
  isAdSpace?: boolean;
  /** Mostrar sólo uno de los dos (el formulario de espacios los separa). */
  only?: "title" | "description";
  errors: FormikErrors<GoodPostValues> | FormikErrors<ServicePostValues>;
  setFieldValue: (
    field: string,
    value: any,
    shouldValidate?: boolean,
  ) => Promise<void | FormikErrors<GoodPostValues>>;
}) => {
  return (
    <>
      {only !== "description" && (
        <Field
          as={CustomInput}
          name="title"
          label={isAdSpace ? "Título del anuncio" : "Título"}
          description={
            isAdSpace ? "Es lo que se ve en el listado de Explorar." : undefined
          }
          placeholder={
            isAdSpace
              ? "Ej: Spots en La mañana de Soon (FM 99.5)"
              : "Agregue un título"
          }
          isRequired
          aria-label="título"
          isInvalid={!!errors.title}
          errorMessage={errors.title}
          showEmojiPicker
          setFieldValue={setFieldValue}
        />
      )}
      {only !== "title" && (
        <Field
          as={CustomTextarea}
          name="description"
          label="Descripción"
          placeholder={
            isAdSpace
              ? "Contá qué incluye, condiciones, descuentos por volumen…"
              : "Agregue una descripción"
          }
          description="Máximo 2000 caracteres"
          aria-label="descripción"
          isInvalid={!!errors.description}
          errorMessage={errors.description}
        />
      )}
    </>
  );
};

export default memo(TitleDescription);
