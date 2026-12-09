import { apiClient } from "./apiClient";
export const getPaqueteriasAPI = async () => (await apiClient.get("/paqueterias")).data;
export const getCourierSettlementAPI = async (id: string) => (await apiClient.get(`/paqueterias/${id}/liquidaciones`)).data;
export const recordCourierCollectionAPI = async (id: string, orderId: string, data: { pagador: string; receptor: string; monto: number; clave: string }) => (await apiClient.post(`/paqueterias/${id}/liquidaciones/${orderId}/cobros`, data)).data;
export const settleCourierOrderAPI = async (id: string, orderId: string) => (await apiClient.post(`/paqueterias/${id}/liquidaciones/${orderId}/pagar`)).data;
export const setHistoricalCourierShareAPI = async (id: string, orderId: string, monto: number) => (await apiClient.post(`/paqueterias/${id}/liquidaciones/${orderId}/monto-historico`, { monto })).data;
export const getPublicPaqueteriaBySlugAPI = async (slug: string) =>
  (await apiClient.get(`/paqueterias/public/${encodeURIComponent(slug)}`)).data;
export const createPaqueteriaAPI = async (data: unknown) => (await apiClient.post("/paqueterias", data)).data;
export const updatePaqueteriaAPI = async (id: string, data: unknown) => (await apiClient.put(`/paqueterias/${id}`, data)).data;
export const checkPaqueteriaGuideCodeAPI = async (codigoGuia: number, excludeId?: string) =>
  (await apiClient.get("/paqueterias/guide-code-availability", { params: { codigo_guia: codigoGuia, excludeId } })).data;
export const uploadPaqueteriaLogoAPI = async (id: string, file: File) => {
  const formData = new FormData();
  formData.append("logo", file);
  return (await apiClient.post(`/paqueterias/${id}/logo`, formData, { headers: { "Content-Type": "multipart/form-data" } })).data;
};
