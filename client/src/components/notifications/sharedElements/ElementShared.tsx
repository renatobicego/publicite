import {
  CREATE_MAGAZINE,
  GROUPS,
  MAGAZINES,
  POSTS,
  PROFILE,
} from "@/utils/data/urls";
import { parseIsoDate, showDate } from "@/utils/functions/dates";
import { Image, Link } from "@nextui-org/react";
import {
  NotificationCard,
  NotificationImage,
  NotificationBody,
  NotificationOptions,
} from "../NotificationCard";
import { ElementSharedNotification, ShareTypesEnum } from "@/types/userTypes";
import { FaShareAlt } from "react-icons/fa";
import { useNotificationsIsOpen } from "@/components/Header/Notifications/notificationsOptionsProvider";
import { getFileUrl } from "@/utils/functions/fileUrl";

const ElementShared = ({
  notification,
}: {
  notification: ElementSharedNotification;
}) => {
  const { setIsOpen } = useNotificationsIsOpen();
  const {
    frontData: {
      share: { _id, description, username, type, imageUrl },
    },
    viewed,
    backData: { userIdFrom },
  } = notification;

  const typeToShow: Record<ShareTypesEnum, string> = {
    group: "el grupo",
    post: "el anuncio",
    magazine: "la revista",
    user: "el perfil",
  };

  const getOptions = () => {
    const options = [];
    switch (type) {
      case "group":
        options.push({
          label: "Ver Grupo",
          as: Link,
          color: "default",
          onClick: () => setIsOpen(false),
          className: "text-text-color",
          href: `${GROUPS}/${_id}`,
        });
      case "magazine":
        options.push({
          label: "Ver Revista",
          as: Link,
          color: "default",
          onClick: () => setIsOpen(false),
          className: "text-text-color",
          href: `${MAGAZINES}/${_id}`,
        });
      case "post":
        options.push({
          label: "Ver Anuncio",
          as: Link,
          color: "default",
          onClick: () => setIsOpen(false),
          className: "text-text-color",
          href: `${POSTS}/${_id}`,
        });
        options.push({
          label: "Crear Revista Compartida",
          as: Link,
          color: "default",
          onClick: () => setIsOpen(false),
          className: "text-text-color",
          href: `${CREATE_MAGAZINE}/compartida/${userIdFrom}/${_id}`,
        });
      case "user":
        options.push({
          label: "Ver Cartel de Usuario",
          as: Link,
          color: "default",
          onClick: () => setIsOpen(false),
          className: "text-text-color",
          href: `${PROFILE}/${_id}`,
        });
        return options;
    }
  };
  return (
    <NotificationCard isNew={!viewed} id={notification._id}>
      <NotificationImage>
        {imageUrl ? (
          <Image
            radius="sm"
            src={getFileUrl(imageUrl)}
            alt={"foto de portada de" + description}
            removeWrapper
            className="object-cover w-full h-full"
          />
        ) : (
          <FaShareAlt className="text-petition size-10" />
        )}
      </NotificationImage>
      <NotificationBody>
        <p className="text-sm text-text-color">
          <span className="font-semibold">{username}</span> te ha compartido{" "}
          {typeToShow[type]}
          <span className="font-semibold"> {description}</span>.
        </p>
      </NotificationBody>
      <NotificationOptions
        date={showDate(parseIsoDate(notification.date))}
        items={getOptions() as any}
      />
    </NotificationCard>
  );
};

export default ElementShared;
