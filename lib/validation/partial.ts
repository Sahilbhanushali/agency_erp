import { z } from "zod"

/** The schema with every `.default()` removed, keeping optional/nullable wrappers. */
function withoutDefault(schema: z.ZodType): z.ZodType {
  if (schema instanceof z.ZodDefault || schema instanceof z.ZodPrefault) return withoutDefault(schema.unwrap() as z.ZodType)
  if (schema instanceof z.ZodOptional) return withoutDefault(schema.unwrap() as z.ZodType).optional()
  if (schema instanceof z.ZodNullable) return withoutDefault(schema.unwrap() as z.ZodType).nullable()
  return schema
}

/**
 * An update schema: every field optional and *no defaults*.
 *
 * Use this instead of `.partial()` for PATCH/PUT bodies. Since zod 4, `.partial()` still
 * fills a missing key from its `.default()`, so an update that only changed the title
 * would also reset every defaulted field (task priority, invoice tax rate…) to its
 * default. Here a missing key stays missing and the stored value is kept.
 */
export function updateSchemaOf<Shape extends z.ZodRawShape>(schema: z.ZodObject<Shape>) {
  const optional = Object.fromEntries(
    Object.entries(schema.shape).map(([key, field]) => [key, withoutDefault(field as z.ZodType).optional()]),
  )
  // extend() keeps the object's strict/passthrough setting.
  return schema.extend(optional) as unknown as z.ZodObject<{ [K in keyof Shape]: z.ZodOptional<Shape[K]> }>
}
