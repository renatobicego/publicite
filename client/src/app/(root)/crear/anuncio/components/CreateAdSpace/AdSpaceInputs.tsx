"use client";
import { useState } from "react";
import { Field, useFormikContext } from "formik";
import { Button, Checkbox, CheckboxGroup, Chip } from "@nextui-org/react";
import { FaPlus } from "react-icons/fa6";
import { CustomInput, CustomSelect } from "@/components/inputs/CustomInputs";
import { AdSpaceMedium, AdSpacePostValues } from "@/types/postTypes";
import {
  AD_SPACE_EDITIONS,
  AD_SPACE_FIELD_LABEL,
  AD_SPACE_FIELD_PLACEHOLDER,
  AD_SPACE_FORMAT_SUGGESTIONS,
  AD_SPACE_MEDIUMS,
  AD_SPACE_NETWORK_OPTIONS,
  AdSpaceField,
  adSpaceMediumOf,
} from "@/utils/data/adSpaces";

const MAX_FORMATS = 10;

/**
 * Datos propios del espacio publicitario, en tres partes para que el
 * formulario ponga primero lo obligatorio:
 * - `medium`: qué tipo de espacio es (radio, vía pública…);
 * - `required`: nombre del medio, datos obligatorios del medio y el link si
 *   es de internet;
 * - `optional`: el resto de los datos del medio, audiencia, link y formatos.
 * La dirección del cartel y el alcance del medio no se piden: salen del mapa
 * y de "¿Dónde se ve?".
 */
const AdSpaceInputs = ({
  part,
  canChangeMedium = true,
}: {
  part: "medium" | "required" | "optional";
  canChangeMedium?: boolean;
}) => {
  const { values, setFieldValue, errors } =
    useFormikContext<AdSpacePostValues>();
  const adSpace = values.adSpace;
  const info = adSpaceMediumOf(adSpace?.medium);
  const [formatDraft, setFormatDraft] = useState("");
  const formats = adSpace?.formats ?? [];

  const addFormat = (value: string) => {
    const v = value.trim();
    if (!v || formats.length >= MAX_FORMATS) return;
    if (formats.some((f) => f.toLowerCase() === v.toLowerCase())) return;
    setFieldValue("adSpace.formats", [...formats, v]);
    setFormatDraft("");
  };

  const textField = (field: AdSpaceField, required = false) => (
    <Field
      key={field}
      as={CustomInput}
      name={`adSpace.${field}`}
      label={AD_SPACE_FIELD_LABEL[field]}
      placeholder={AD_SPACE_FIELD_PLACEHOLDER[field] ?? ""}
      aria-label={AD_SPACE_FIELD_LABEL[field]}
      isRequired={required}
      value={(adSpace as any)?.[field] ?? ""}
    />
  );

  const mediumField = (field: AdSpaceField) => {
    const required = !!info?.required.includes(field);
    switch (field) {
      case "band":
        return (
          <Field
            key={field}
            as={CustomSelect}
            items={[
              { value: "FM", label: "FM" },
              { value: "AM", label: "AM" },
            ]}
            getItemValue={(i: any) => i.value}
            getItemLabel={(i: any) => i.label}
            getItemTextValue={(i: any) => i.label}
            name="adSpace.band"
            label="Banda"
            placeholder="AM o FM"
            aria-label="banda"
            isRequired={required}
          />
        );
      case "edition":
        return (
          <Field
            key={field}
            as={CustomSelect}
            items={AD_SPACE_EDITIONS}
            getItemValue={(i: any) => i.value}
            getItemLabel={(i: any) => i.label}
            getItemTextValue={(i: any) => i.label}
            name="adSpace.edition"
            label="Edición"
            placeholder="Papel, digital o ambas"
            aria-label="edición"
            isRequired={required}
          />
        );
      case "illuminated":
        return (
          <Checkbox
            key={field}
            size="sm"
            isSelected={!!adSpace?.illuminated}
            onValueChange={(v) => setFieldValue("adSpace.illuminated", v)}
          >
            Iluminado de noche
          </Checkbox>
        );
      case "networks":
        return (
          <CheckboxGroup
            key={field}
            label="Redes donde publica"
            orientation="horizontal"
            size="sm"
            isRequired={required}
            value={adSpace?.networks ?? []}
            onValueChange={(v) => setFieldValue("adSpace.networks", v)}
            classNames={{ label: "font-medium text-[0.8125rem]" }}
            className="sm:col-span-2"
          >
            {AD_SPACE_NETWORK_OPTIONS.map((network) => (
              <Checkbox key={network} value={network}>
                {network}
              </Checkbox>
            ))}
          </CheckboxGroup>
        );
      case "followers":
        return (
          <Field
            key={field}
            as={CustomInput}
            type="number"
            min={0}
            name="adSpace.followers"
            label="Seguidores"
            placeholder="Ej: 25000"
            aria-label="seguidores"
            value={adSpace?.followers ?? ""}
          />
        );
      default:
        return textField(field, required);
    }
  };

  const linkField = (required: boolean) => (
    <Field
      as={CustomInput}
      name="adSpace.mediaUrl"
      label={required ? "Link al sitio o perfil" : "Link al medio"}
      placeholder="https://"
      aria-label="link"
      isRequired={required}
      value={adSpace?.mediaUrl ?? ""}
    />
  );

  if (part === "medium") {
    return (
      <div className="flex flex-col gap-2" id="ad-space-data">
        <p className="text-[0.8125rem] font-medium">
          ¿Qué espacio publicitario ofrecés?{" "}
          <span className="text-danger">*</span>
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {AD_SPACE_MEDIUMS.map((medium) => {
            const Icon = medium.icon;
            const selected = adSpace?.medium === medium.key;
            return (
              <Button
                key={medium.key}
                variant={selected ? "solid" : "flat"}
                color="warning"
                className={`h-16 flex-col gap-1 ${selected ? "text-white" : ""}`}
                isDisabled={!canChangeMedium && !selected}
                onPress={() =>
                  setFieldValue("adSpace.medium", medium.key as AdSpaceMedium)
                }
              >
                <Icon className="size-5" />
                {medium.label}
              </Button>
            );
          })}
        </div>
        {typeof errors.adSpace === "string" && (
          <p className="text-danger text-sm">{errors.adSpace}</p>
        )}
      </div>
    );
  }

  if (!info) return null;

  if (part === "required") {
    const requiredFields = info.fields.filter((f) => info.required.includes(f));
    return (
      <div className="grid gap-4 sm:grid-cols-2 items-start">
        {/* En vía pública el cartel lo comercializa la propia cuenta: se usa
            el nombre de empresa del registro. */}
        {!info.mediaNameFromAccount && (
          <Field
            as={CustomInput}
            name="adSpace.mediaName"
            label={info.mediaNameLabel}
            aria-label={info.mediaNameLabel}
            isRequired
            value={adSpace.mediaName ?? ""}
            description="Se muestra en el detalle, junto a los datos del medio."
          />
        )}
        {requiredFields.map(mediumField)}
        {info.reach === "online" && linkField(true)}
      </div>
    );
  }

  // Opcionales
  const optionalFields = info.fields.filter((f) => !info.required.includes(f));
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2 items-start">
        {optionalFields.map(mediumField)}
        {textField("audience")}
        {info.reach !== "online" && linkField(false)}
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-[0.8125rem] font-medium">Formatos que ofrecés</p>
        <div className="flex flex-wrap gap-2">
          {formats.map((format) => (
            <Chip
              key={format}
              onClose={() =>
                setFieldValue(
                  "adSpace.formats",
                  formats.filter((f) => f !== format)
                )
              }
              variant="flat"
              color="warning"
            >
              {format}
            </Chip>
          ))}
          {AD_SPACE_FORMAT_SUGGESTIONS[info.key]
            .filter((s) => !formats.includes(s))
            .map((suggestion) => (
              <Chip
                key={suggestion}
                variant="bordered"
                className="cursor-pointer"
                startContent={<FaPlus className="size-3" />}
                onClick={() => addFormat(suggestion)}
              >
                {suggestion}
              </Chip>
            ))}
        </div>
        {formats.length < MAX_FORMATS && (
          <div className="flex items-end gap-2">
            <input
              className="flex-1 rounded-full border-[0.5px] border-default-300 px-4 py-2 text-[0.8125rem]"
              placeholder="Otro formato"
              value={formatDraft}
              onChange={(e) => setFormatDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addFormat(formatDraft);
                }
              }}
              maxLength={60}
            />
            <Button
              size="sm"
              radius="full"
              variant="flat"
              onPress={() => addFormat(formatDraft)}
            >
              Agregar
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};

export default AdSpaceInputs;
