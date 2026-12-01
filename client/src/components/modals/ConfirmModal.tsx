"use client";
import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Tooltip,
  useDisclosure,
} from "@nextui-org/react";
import React, { useEffect } from "react";

const ConfirmModal = ({
  ButtonAction,
  message,
  tooltipMessage,
  confirmText,
  onConfirm,
  customOpen,
  sideText,
}: {
  ButtonAction: React.JSX.Element;
  message: string;
  tooltipMessage: string;
  confirmText: string;
  onConfirm: () => void;
  customOpen?: (openModal: () => void) => void; // Custom open function
  sideText?: string;
}) => {
  const { isOpen, onOpen, onOpenChange } = useDisclosure();

  useEffect(() => {
    // If customOpen is passed, set the openModal function to it
    if (customOpen) {
      customOpen(onOpen);
    }
  }, [customOpen, onOpen]);
  return (
    <>
      {/* Sin botón propio (<></>, se abre con customOpen) no hay tooltip: en
          React 19.3 el ref de un Fragment no es un elemento y el Tooltip de
          NextUI rompe al medirlo con ResizeObserver. */}
      {ButtonAction.type !== React.Fragment && (
        <Tooltip placement="bottom" content={tooltipMessage}>
          {React.cloneElement(ButtonAction, { onPress: onOpen })}
        </Tooltip>
      )}
      <Modal
        radius="lg"
        className="p-2"
        classNames={{
          wrapper: "z-[100000000]",
          backdrop: "z-[100000000]",
        }}
        backdrop="blur"
        placement="center"
        isOpen={isOpen}
        onOpenChange={onOpenChange}
      >
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="flex flex-col gap-1">
                {message}
              </ModalHeader>
              {sideText && <ModalBody>{sideText}</ModalBody>}
              <ModalFooter>
                <Button
                  color="secondary"
                  variant="solid"
                  radius="full"
                  onPress={onClose}
                >
                  Cancelar
                </Button>
                <Button
                  color="danger"
                  radius="full"
                  variant="solid"
                  onPress={() => {
                    onClose();
                    onConfirm();
                  }}
                >
                  {confirmText}
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
};

export default ConfirmModal;
