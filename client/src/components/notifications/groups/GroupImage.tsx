import { Image } from "@nextui-org/react";
import { NotificationImage } from "../NotificationCard";
import { Group } from "@/types/groupTypes";
import { getFileUrl } from "@/utils/functions/fileUrl";


const GroupImage = ({
  group,
}: {
  group: Pick<Group, "_id" | "name" | "profilePhotoUrl">;
}) => {
  return (
    <NotificationImage>
      <Image
        radius="full"
        src={
          group.profilePhotoUrl
            ? getFileUrl(group.profilePhotoUrl)
            : "/groupLogo.png"
        }
        alt={"foto de portada de" + group.name}
        className="object-cover w-16 h-16"
      />
    </NotificationImage>
  );
};

export default GroupImage;
