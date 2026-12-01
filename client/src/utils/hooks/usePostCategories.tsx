"use client"
import { getCategories } from "@/services/postsServices";
import { PostCategory } from "@/types/postTypes";
import { useEffect, useState } from "react";
import { toastifyError } from "../functions/toastify";

/** `enabled = false` no pide las categorías (p. ej. espacios publicitarios). */
const usePostCategories = (enabled = true) => {
  const [categories, setCategories] = useState<PostCategory[]>([]);
  useEffect(() => {
    if (!enabled) return;
    getCategories().then((data) => {
      if (data.error) {
        toastifyError(data.error);
        return;
      }
      setCategories(data);
    });
  }, [enabled]);

  return { categories, setCategories };
};

export default usePostCategories;
