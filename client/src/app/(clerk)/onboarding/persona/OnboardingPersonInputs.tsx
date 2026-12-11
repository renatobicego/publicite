import {
  CustomDateInput,
  CustomInput,
  CustomSelect,
  CustomTextarea,
} from "@/components/inputs/CustomInputs";
import PlaceAutocomplete from "@/components/inputs/PlaceAutocomplete";
import { UserPersonFormValues } from "@/types/userTypes";
import { CalendarDate, getLocalTimeZone, today } from "@internationalized/date";
import { Field, FormikErrors } from "formik";
import { memo } from "react";
import { isIdentityVerificationEnabled } from "@/utils/functions/identityVerification";

interface OnboardingPersonInputsProps {
  initialValues: UserPersonFormValues;
  errors: FormikErrors<UserPersonFormValues>;
  setFieldValue: (
    field: string,
    value: any,
    shouldValidate?: boolean
  ) => Promise<void | FormikErrors<UserPersonFormValues>>;
  setFieldError: (field: string, message: string | undefined) => void;
}

const OnboardingPersonInputs = ({
  initialValues,
  errors,
  setFieldValue,
  setFieldError,
}: OnboardingPersonInputsProps) => {
  const genderItems = [
    { name: "Masculino", value: "M" },
    { name: "Femenino", value: "F" },
    { name: "No Binario", value: "X" },
    { name: "Otro", value: "O" },
  ];
  const verifiesIdentity = isIdentityVerificationEnabled();
  const maxBirthdate = today(getLocalTimeZone()).subtract({ years: 18 });
  return (
    <>
      {/* Precargados de Clerk. Con la verificación prendida se comparan con los
          del DNI, por eso se pueden corregir acá. */}
      <Field
        as={CustomInput}
        name="name"
        label="Nombre"
        aria-label="nombre"
        isRequired
        isInvalid={!!errors.name}
        errorMessage={errors.name}
        placeholder="Ingrese su nombre"
        description={
          verifiesIdentity ? "Como figura en su DNI." : undefined
        }
      />
      <Field
        as={CustomInput}
        name="lastName"
        label="Apellido"
        aria-label="apellido"
        isRequired
        isInvalid={!!errors.lastName}
        errorMessage={errors.lastName}
        placeholder="Ingrese su apellido"
        description={
          verifiesIdentity ? "Como figura en su DNI." : undefined
        }
      />
      <Field
        as={CustomDateInput}
        isRequired
        maxValue={maxBirthdate}
        name="birthDate"
        label="Fecha de Nacimiento"
        description="Debe ser mayor de 18 años"
        aria-label="fecha de nacimiento"
        isInvalid={!!errors.birthDate}
        errorMessage={errors.birthDate}
        onChange={(value: CalendarDate) => {
          if (!value) return;
          if (value.compare(maxBirthdate) > 0) {
            setFieldError("birthDate", "Debe ser mayor de 18 años");
            return;
          }
          setFieldValue("birthDate", value ? value.toString() : "");
          setFieldError("birthDate", undefined);
        }}
      />
      <Field
        as={CustomInput}
        name="dni"
        label="DNI"
        aria-label="dni"
        isRequired
        isInvalid={!!errors.dni}
        type="text"
        errorMessage={errors.dni}
        placeholder="Ingrese su DNI sin puntos ni espacios"
        description={
          verifiesIdentity
            ? "Verificamos su DNI con los registros oficiales junto con su nombre, apellido y fecha de nacimiento. También lo usamos para facturar si se suscribe."
            : "Utilizaremos su DNI para realizar la facturación en caso de suscribirse."
        }
      />
      <Field
        as={CustomInput}
        name="contact.phone"
        label="Teléfono"
        aria-label="telefono"
        isInvalid={!!errors.contact?.phone}
        type="tel"
        errorMessage={errors.contact?.phone}
        placeholder="Ingrese su teléfono"
      />
      <Field
        as={PlaceAutocomplete}
        isRequired
        name="countryRegion"
        isInvalid={!!errors.countryRegion}
        errorMessage={errors.countryRegion}
        onSelectionChange={(value: string) =>
          setFieldValue("countryRegion", value)
        }
      />
      <Field
        as={CustomSelect}
        name="gender"
        isRequired
        label="Género"
        aria-label="genero"
        placeholder="Seleccione su género"
        description={
          verifiesIdentity
            ? "Elija el sexo que figura en su DNI."
            : undefined
        }
        items={genderItems}
        defaultSelectedKeys={[initialValues.gender]}
        isInvalid={!!errors.gender}
        errorMessage={errors.gender}
        getItemLabel={(item: { name: string; value: string }) => item.name}
        getItemTextValue={(item: { name: string; value: string }) => item.name}
        getItemValue={(item: { name: string; value: string }) => item.value}
      />
      <Field
        as={CustomTextarea}
        name="description"
        label="Descripción (opcional)"
        aria-label="apellido"
        placeholder="Ingrese una descripción para su cartel de usuario"
      />
    </>
  );
};

export default memo(OnboardingPersonInputs);
