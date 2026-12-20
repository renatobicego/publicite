import { ObjectType, Field } from '@nestjs/graphql';

@ObjectType()
export class PostContactSeller {
  @Field(() => String)
  _id: string;

  @Field(() => String)
  title: string;

  @Field(() => String, { nullable: true })
  description: string;

  @Field(() => String)
  postType: string;

  @Field(() => String)
  price: string;

  @Field(() => [String], { nullable: true })
  imagesUrls: string[];

  @Field(() => String, { nullable: true })
  petitionType: string;

  @Field(() => String, { nullable: true })
  toPrice: string;

  @Field(() => String, { nullable: true })
  frequencyPrice: string;
}

@ObjectType()
export class ClientContactSeller {
  @Field(() => String, { nullable: true })
  _id: string;

  @Field(() => String)
  name: string;

  @Field(() => String)
  email: string;

  @Field(() => String)
  lastName: string;

  @Field(() => String, { nullable: true })
  username: string;

  @Field(() => String, { nullable: true })
  phone: string;

  @Field(() => String)
  message: string;
}

@ObjectType()
export class front_data_CONTACTSELLER {
  // Opcional: si el anuncio se borró, el aviso no rompe la lista entera.
  @Field(() => PostContactSeller, { nullable: true })
  post: PostContactSeller;

  @Field(() => ClientContactSeller)
  client: ClientContactSeller;
}
