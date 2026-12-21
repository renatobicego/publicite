import gql from "graphql-tag";

// Subidas a Firebase Storage (server: module_shared/file-storage).

export const createUploadSessionsMutation = gql`
  mutation CreateUploadSessions(
    $inputs: [CreateUploadSessionInput!]!
    $origin: String
  ) {
    createUploadSessions(inputs: $inputs, origin: $origin) {
      key
      uploadUrl
      publicUrl
    }
  }
`;

export const confirmUploadsMutation = gql`
  mutation ConfirmUploads($keys: [String!]!) {
    confirmUploads(keys: $keys) {
      key
      url
      sizeBytes
      contentType
    }
  }
`;

export const deleteStoredFilesMutation = gql`
  mutation DeleteStoredFiles($keys: [String!]!) {
    deleteStoredFiles(keys: $keys)
  }
`;
