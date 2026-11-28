import { createCollection } from "./collection";
import type { Biller, Employee, Property, Vendor } from "../data/services";

/** User-managed records. Every list starts empty. */
export const billers = createCollection<Biller>("billers", "eruppee.billers.v1");
export const vendors = createCollection<Vendor>("vendors", "eruppee.vendors.v2");
export const properties = createCollection<Property>("properties", "eruppee.properties.v1");
export const employees = createCollection<Employee>("employees", "eruppee.employees.v1");

export function legacyCompanyCollections() {
  return {
    billers: billers.legacy(),
    vendors: vendors.legacy(),
    properties: properties.legacy(),
    employees: employees.legacy(),
  };
}

export function hydrateCompanyCollections(data: ReturnType<typeof legacyCompanyCollections>) {
  billers.hydrate(data.billers);
  vendors.hydrate(data.vendors);
  properties.hydrate(data.properties);
  employees.hydrate(data.employees);
}

export function clearLegacyCollections() {
  billers.clearLegacy();
  vendors.clearLegacy();
  properties.clearLegacy();
  employees.clearLegacy();
}
