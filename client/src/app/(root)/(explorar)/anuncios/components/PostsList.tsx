"use client";
import SelectPostType from "@/components/inputs/SelectPostType";
import { postTypesItems } from "@/utils/data/selectData";
import {
  POST_BEST,
  POST_CONTACTS,
  POST_NEXT_TO_EXPIRE,
  POST_RECENTS,
  POSTS,
} from "@/utils/data/urls";
import { usePathname } from "next/navigation";
import PostListLogic from "./PostListLogic";
import SelectManualLocationModal from "@/components/modals/SelectManualLocation/SelectManualLocationModal";
import { PostsDataTypes } from "@/utils/data/fetchDataByType";

const PostsList = ({
  postTypeVisited,
  hideMap,
}: {
  postTypeVisited: PostsDataTypes;
  hideMap?: boolean;
}) => {
  const pathname = usePathname();

  // Function to determine the title based on path and post type
  const titleToShow = () => {
    const typeSelected =
      postTypeVisited.typeOfData === "posts" ||
      postTypeVisited.typeOfData === "contactPosts"
        ? postTypesItems.find(
            (pType) => pType.value === postTypeVisited.postType
          )?.label ?? "Todos"
        : "";

    switch (true) {
      case pathname.includes(`${POST_RECENTS}`):
        return "Anuncios de Hoy - " + typeSelected;
      case pathname.includes(`${POST_BEST}`):
        return "Mejor Puntuados";
      case pathname.includes(`${POST_NEXT_TO_EXPIRE}`):
        return "Próximos a Vencer";
      case pathname.includes(`${POST_CONTACTS}`):
        return "Anuncios de Contactos - " + typeSelected;
      case pathname.includes(POSTS):
        return "Recomendados - " + typeSelected;
      default:
        return "Anuncios - " + typeSelected;
    }
  };
  return (
    <section className="w-full flex-col flex gap-4 items-start">
      <h2>{titleToShow()}</h2>
      {/* Filtros en una fila: tipo de anuncio y ubicación. */}
      <div className="flex w-full flex-wrap items-end gap-x-6 gap-y-2">
        <SelectPostType
          postType={
            "postType" in postTypeVisited &&
            !(postTypeVisited.postType === "libre")
              ? (postTypeVisited.postType as PostType)
              : "all"
          }
        />
        {!hideMap && (
          <SelectManualLocationModal
            showAlways
            buttonClassName="shrink-0 self-end"
          />
        )}
      </div>
      <PostListLogic postType={postTypeVisited} />
    </section>
  );
};

export default PostsList;
