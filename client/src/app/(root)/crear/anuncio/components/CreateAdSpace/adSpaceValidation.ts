import { mixed, number, object } from "yup";
import { AdSpaceData } from "@/types/postTypes";
import { validateAdSpace } from "@/utils/data/adSpaces";
import {
  postEditValidation,
  postValidation,
} from "../CreateForm/postValidation";

const adSpaceField = mixed<AdSpaceData>().test(
  "adSpace",
  "Completá los datos del espacio publicitario",
  function (value) {
    const error = validateAdSpace(value as AdSpaceData);
    return error ? this.createError({ message: error }) : true;
  }
);

// El precio es de referencia y puede quedar "a pactar" o sin precio.
const referencePrice = number()
  .optional()
  .min(1, "El precio debe ser mayor a 1")
  .max(200000000, "El precio debe ser menor a 200.000.000");

// Sin categoría: el medio hace de categoría (el server la descarta).
export const adSpaceValidation = postValidation
  .omit(["category"])
  .shape({ adSpace: adSpaceField, price: referencePrice });

export const adSpaceEditValidation = postEditValidation
  .omit(["category", "price"])
  .shape({ adSpace: adSpaceField, price: referencePrice });
