import { apiClient } from "./apiClient";

export type Integration = { _id: string; name: string; active: boolean; keyPrefix: string; lastUsedAt: string | null; createdAt: string };
export type SkuMapping = { _id: string; sku: string; productId: string; variantKey: string; branchId: string };
export type ProductOption = { productId: string; name: string; branchId: string; variantKey: string; attributes: Record<string, string> };
export type ProductOptions = { variants: ProductOption[]; branches: { id: string; name: string }[]; hasMore: boolean };
export type IntegrationActivity = { _id: string; externalOrderId?: string; type?: string; status: string; errorCode?: string; createdAt: string };
export type PageResult<T> = { rows: T[]; total: number };
export const integrationErrorMessage = (error: unknown) => {
  const response = (error as { response?: { data?: { error?: { message?: string }; msg?: string } } })?.response;
  return response?.data?.error?.message || response?.data?.msg || "No se pudo completar la solicitud. Intenta nuevamente.";
};
export const externalIntegrations = {
  list: async () => (await apiClient.get<{ rows: Integration[] }>("/external-integrations")).data.rows,
  create: async (name: string) => (await apiClient.post<{ key: string; integration: Integration }>("/external-integrations", { name })).data,
  setActive: async (id: string, active: boolean) => { await apiClient.patch(`/external-integrations/${id}`, { active }); },
  regenerate: async (id: string) => (await apiClient.post<{ key: string }>(`/external-integrations/${id}/regenerate`, {})).data,
  mappings: async (id: string, page: number) => (await apiClient.get<PageResult<SkuMapping>>(`/external-integrations/${id}/mappings`, { params: { page, limit: 10 } })).data,
  saveMapping: async (id: string, mapping: Omit<SkuMapping, "_id">) => { await apiClient.put(`/external-integrations/${id}/mappings`, mapping); },
  removeMapping: async (id: string, mappingId: string) => { await apiClient.delete(`/external-integrations/${id}/mappings/${mappingId}`); },
  activity: async (id: string, page: number) => (await apiClient.get<PageResult<IntegrationActivity>>(`/external-integrations/${id}/activity`, { params: { page, limit: 10 } })).data,
  options: async (page: number) => (await apiClient.get<ProductOptions>("/external-integrations/options/products", { params: { page, limit: 20 } })).data,
  guide: async () => (await apiClient.get<string>("/integration/docs", { responseType: "text" })).data,
};
