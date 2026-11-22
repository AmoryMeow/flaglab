export type Check =
  | {
      readonly attribute: string;
      readonly operator: 'equals' | 'notEquals';
      readonly value: string | number | boolean;
    }
  | {
      readonly attribute: string;
      readonly operator: 'in' | 'notIn';
      readonly value: readonly string[] | readonly number[];
    }
  | {
      readonly attribute: string;
      readonly operator: 'contains' | 'startsWith';
      readonly value: string;
    }
  | {
      readonly attribute: string;
      readonly operator: 'lt' | 'lte' | 'gt' | 'gte';
      readonly value: number;
    }
  | {
      readonly attribute: string;
      readonly operator: 'has';
      readonly value: string;
    }
  | {
      readonly attribute: string;
      readonly operator: 'hasAny';
      readonly value: readonly string[];
    }
  | {
      readonly attribute: string;
      readonly operator: 'exists' | 'notExists';
    };

export type Operator = Check['operator'];
export type Condition = readonly Check[];
