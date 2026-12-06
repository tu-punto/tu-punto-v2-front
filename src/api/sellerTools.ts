import { apiClient } from "./apiClient";

export const getSellerToolsConfig = async () => (await apiClient.get("/seller/tools/config")).data;
export const saveSellerToolsConfig = async (data: any) => (await apiClient.put("/seller/tools/config", data)).data;
export const getSellerToolsOffer = async () => (await apiClient.get("/seller/tools/offer")).data;
export const respondSellerToolsOffer = async (data: any) => (await apiClient.post("/seller/tools/offer", data)).data;
