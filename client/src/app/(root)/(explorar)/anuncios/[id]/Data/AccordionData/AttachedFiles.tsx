import { PostAttachedFile } from "@/types/postTypes";

import { Chip, Link } from "@nextui-org/react";
import { FaFile } from "react-icons/fa6";
import { getFileUrl } from "@/utils/functions/fileUrl";

const AttachedFiles = ({
  attachedFiles,
}: {
  attachedFiles: PostAttachedFile[];
}) => {
  return (
    <div className="flex gap-2 w-full flex-wrap">
      {attachedFiles.map((file) => (
        <Chip
          key={file._id}
          color="secondary"
          variant="bordered"
          className="px-2"
          as={Link}
          target={"_blank"}
          startContent={<FaFile />}
          href={getFileUrl(file.url)}
        >
          {file.label}
        </Chip>
      ))}
    </div>
  );
};

export default AttachedFiles;
