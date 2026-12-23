import type { Response } from 'express';
import type { components, operations } from './api.gen.ts';

export type Schemas = components['schemas'];

type Json<R> = R extends { content: { 'application/json': infer Body } } ? Body : never;
type Responses<Id extends keyof operations> = operations[Id]['responses'];

/** Response của một endpoint: chỉ nhận đúng các dạng body ghi trong api.spec.yaml. */
export type Reply<Id extends keyof operations> = Response<{ [S in keyof Responses<Id>]: Json<Responses<Id>[S]> }[keyof Responses<Id>]>;
