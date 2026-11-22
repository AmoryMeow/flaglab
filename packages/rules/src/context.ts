export type AttributeValue = string | number | boolean | readonly string[];
export type Context = Readonly<Record<string, AttributeValue>> & {
  readonly userId?: string;
  readonly accountId?: string;
  readonly deviceId?: string;
};
