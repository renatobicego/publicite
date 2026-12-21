import { Image, Link, Spinner, useDisclosure } from "@nextui-org/react";
import {
  NotificationBody,
  NotificationCard,
  NotificationImage,
  NotificationOptions,
} from "../NotificationCard";
import {
  PostCalificationNotification,
  PostCalificationNotificationType,
} from "@/types/postTypes";
import { POSTS } from "@/utils/data/urls";
import { parseIsoDate, showDate } from "@/utils/functions/dates";
import { lazy, Suspense } from "react";
import { postCalificationNotificationMessages } from "./notificationMessages";
import { useNotificationsIsOpen } from "@/components/Header/Notifications/notificationsOptionsProvider";
import { getFileUrl } from "@/utils/functions/fileUrl";
const ReviewPost = lazy(
  () => import("@/components/modals/ReviewModal/ReviewPost")
);

const ReviewRequest = ({
  notification,
}: {
  notification: PostCalificationNotification;
}) => {
  const { setIsOpen } = useNotificationsIsOpen();
  const {
    frontData: {
      postCalification: { post },
    },
    event,
    date,
    isActionsAvailable,
    viewed,
  } = notification;
  const { imagesUrls } = post;
  const eventType = event as PostCalificationNotificationType;
  const { isOpen, onOpen, onOpenChange } = useDisclosure();
  const getMessageToShow = () => {
    const notificationMessage = postCalificationNotificationMessages[eventType];
    switch (eventType) {
      case "notification_new_calification_request":
        return (
          <p className="text-sm text-text-color">
            {notificationMessage.message}
            <span className="font-semibold"> {post.title}</span>.
          </p>
        );

      case "notification_new_calification_response":
        return (
          <p className="text-sm text-text-color">
            {notificationMessage.message}
            <span className="font-semibold"> {post.title}</span>.
          </p>
        );

      default:
        return <>{notificationMessage.message}</>;
    }
  };

  const getOptionsList = () => {
    const optionsList = [];

    if (
      eventType === "notification_new_calification_request" &&
      isActionsAvailable
    ) {
      optionsList.push({
        label: "Calificar Anuncio",
        onPress: onOpen,
      });
    } else if (eventType === "notification_new_calification_response") {
      optionsList.push({
        label: "Ver Calificación",
        as: Link,
        color: "default",
        onClick: () => setIsOpen(false),
        href: `${POSTS}/${post._id}#opiniones`,
        className: "text-text-color",
      });
    }
    optionsList.push({
      label: "Ver Anuncio",
      as: Link,
      color: "default",
      onClick: () => setIsOpen(false),
      href: `${POSTS}/${post._id}`,
      className: "text-text-color",
    });
    return optionsList;
  };

  return (
    <>
      <NotificationCard isNew={!viewed} id={notification._id}>
        <NotificationImage>
          <Image
            radius="sm"
            src={getFileUrl(imagesUrls[0])}
            alt={"foto de portada de" + post.title}
            className="h-full object-cover w-full"
            classNames={{
              wrapper: "w-full !max-w-full object-cover h-full ",
            }}
          />
        </NotificationImage>
        <NotificationBody>{getMessageToShow()}</NotificationBody>
        <NotificationOptions
          date={showDate(parseIsoDate(date))}
          items={getOptionsList() as any}
        />
      </NotificationCard>
      {eventType === "notification_new_calification_request" && (
        <Suspense fallback={<Spinner color="warning" size="sm" />}>
          <ReviewPost
            isOpen={isOpen}
            onOpenChange={onOpenChange}
            notification={notification}
          />
        </Suspense>
      )}
    </>
  );
};

export default ReviewRequest;
