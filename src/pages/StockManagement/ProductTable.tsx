import { useContext, useEffect, useState } from 'react';
import {Button, Input, Table, Spin, Select, Tooltip, message} from 'antd';
import { CopyOutlined, InfoCircleOutlined, PlusOutlined } from '@ant-design/icons';
import { UserContext } from '../../context/userContext';
import ProductSearcher from './ProductSearcher';
import AddVariantModal from '../Product/AddVariantModal';
import StockPerBranchModal from './StockPerBranchModal';
import { IProduct } from "../../models/productModel.ts";
import { getCategoryByIdAPI } from '../../api/category';
import PricePerBranchModal from "./PricePerBranchModal.tsx"; // corrige el path si es diferente
import ProductPriceMatrixModal from "./ProductPriceMatrixModal.tsx";
import VariantInfoModal from "./VariantInfoModal";
import { reconstructProductFromFlat, fetchFullProductById } from "../../utils/storageHelpers";
import { matchesAllSearchWords } from "../../utils/search";


interface ProductTableProps {
    productsList: any[];
    groupList: any[];
    onUpdateProducts?: () => Promise<void>;
    setStockListForConfirmModal?: (stockList: any[]) => void; // ← NUEVO
    resetSignal?: boolean;
    searchText: string;
    setSearchText: (value: string) => void;
    selectedCategory: string;
    setSelectedCategory: (value: string) => void;
    selectedSeller;
    onShowVariantModal?: (product: any) => void;
    sellersVigentes: any[];
}

type SortField = "name" | "price" | null;
type SortDirection = "asc" | "desc" | null;
type ProductSort = { field: SortField; direction: SortDirection };

const noProductSort: ProductSort = { field: null, direction: null };

const nextProductSort = (current: ProductSort, field: Exclude<SortField, null>): ProductSort => {
    if (current.field !== field) return { field, direction: "asc" };
    if (current.direction === "asc") return { field, direction: "desc" };
    return noProductSort;
};

const sortLabel = (field: Exclude<SortField, null>, sort: ProductSort) => {
    if (sort.field !== field || !sort.direction) return field === "name" ? "Nombre ↕" : "Precio ↕";
    if (field === "name") return sort.direction === "asc" ? "Nombre A-Z" : "Nombre Z-A";
    return sort.direction === "asc" ? "Precio ↑" : "Precio ↓";
};

const ProductTable = ({ productsList, groupList, onUpdateProducts, setStockListForConfirmModal, resetSignal, searchText, setSearchText, selectedCategory, setSelectedCategory, selectedSeller, onShowVariantModal, sellersVigentes}: ProductTableProps) => {
    const [incomeDraft, setIncomeDraft] = useState<Record<string, any>>({});
    const [searcher, setSearcher] = useState<any>({});
    const [tableGroup, setTableGroup] = useState<any[]>([]);
    const [updatedProductsList, setUpdatedProductsList] = useState<any[]>([]);
    const [globalSort, setGlobalSort] = useState<ProductSort>(noProductSort);
    const [groupSortOverrides, setGroupSortOverrides] = useState<Record<string, ProductSort>>({});

    const { user }: any = useContext(UserContext);
    const isSeller = user?.role === 'seller';

    const [variantModalOpen, setVariantModalOpen] = useState(false);
    const [selectedProduct, setSelectedProduct] = useState<any>(null);
    const [selectedReferenceCombination, setSelectedReferenceCombination] = useState<Record<string, string> | null>(null);

    const [infoModalOpen, setInfoModalOpen] = useState(false);
    const [selectedProductInfo, setSelectedProductInfo] = useState<IProduct>(null);
    const [stockModalOpen, setStockModalOpen] = useState(false);
    const [selectedProductoSucursal, setSelectedProductoSucursal] = useState<any[]>([]);
    const [expandedRowKeys, setExpandedRowKeys] = useState<React.Key[]>([]);

    const [categories, setCategories] = useState<any[]>([]);
    useEffect(() => {
        const fetchCategories = async () => {
            try {
                const res = await import('../../api/category').then(m => m.getCategoriesAPI());
                setCategories(res);
            } catch (err) {
                console.error("Error al cargar categorías", err);
            }
        };
        fetchCategories();
    }, []);
    useEffect(() => {
        if (resetSignal) {
            setIncomeDraft({});
        }
    }, [resetSignal]);

    useEffect(() => {
        setIncomeDraft({});
    }, [selectedSeller]);

    useEffect(() => {
        setStockListForConfirmModal?.(Object.values(incomeDraft));
    }, [incomeDraft, setStockListForConfirmModal]);

    const handleDraftIncomeChange = (record: any, rawValue: string) => {
        if (rawValue === "") {
            setIncomeDraft((previousDraft) => {
                const { [record.key]: _removedEntry, ...nextDraft } = previousDraft;
                return nextDraft;
            });
            return;
        }

        const stock = Number(rawValue);
        if (!Number.isFinite(stock)) return;

        setIncomeDraft((previousDraft) => {
            if (stock === 0) {
                const { [record.key]: _removedEntry, ...nextDraft } = previousDraft;
                return nextDraft;
            }

            return {
                ...previousDraft,
                [record.key]: {
                    id_vendedor: record.id_vendedor,
                    product: {
                        _id: record._id,
                        nombre_producto: record.nombre_producto,
                        nombre_categoria: record.categoria || record.nombre_categoria || "Sin categoria",
                        variantes: record.variantes_obj || record.variantes || record.variant || {},
                        precio: record.precio ?? "-",
                        stock: record.stock ?? "-"
                    },
                    newStock: {
                        productId: record._id,
                        sucursalId: record.sucursalId,
                        stock
                    }
                }
            };
        });
    };

    const openInfoModal = (product: any) => {
        setSelectedProductInfo(product);
        setInfoModalOpen(true);
    };

    const closeInfoModal = () => {
        setSelectedProductInfo(null);
        setInfoModalOpen(false);
    };

    const openVariantModal = async (product: any, referenceCombination: Record<string, string> | null = null) => {
        const sucursalId = localStorage.getItem("sucursalId") || "";

        let fullProduct = await fetchFullProductById(product._id);

        if (!fullProduct && Array.isArray(product?.sucursales)) {
            fullProduct = product;
        }

        if (!fullProduct && sucursalId) {
            fullProduct = reconstructProductFromFlat({
                flatProducts: updatedProductsList,
                productId: product._id,
                sucursalId
            });
        }

        if (!fullProduct) {
            message.error("No se pudo obtener el producto completo para agregar variantes.");
            return;
        }

        setSelectedReferenceCombination(referenceCombination);
        setSelectedProduct(fullProduct);
        setVariantModalOpen(true);
    };


    const closeVariantModal = () => {
        setSelectedProduct(null);
        setSelectedReferenceCombination(null);
        setVariantModalOpen(false);
    };
    const [selectedVariantName, setSelectedVariantName] = useState("");
    const [selectedProductForStock, setSelectedProductForStock] = useState<any>(null);
    const handleVariantAdded = async () => {
        if (typeof onUpdateProducts === "function") {
            await onUpdateProducts();
        }
        closeVariantModal();
    };
    const openStockModal = async (variantName: string, product: any) => {
        const fullProduct = await fetchFullProductById(product._id);
        if (!fullProduct) {
            message.error("No se pudo obtener el producto completo");
            return;
        }

        setSelectedVariantName(variantName);
        setSelectedProductForStock(fullProduct);
        setStockModalOpen(true);
    };

    const closeStockModal = () => {
        setSelectedVariantName("");
        setSelectedProductForStock(null);
        setStockModalOpen(false);
    };
    const [priceModalOpen, setPriceModalOpen] = useState(false);
    const [selectedProductForPrice, setSelectedProductForPrice] = useState<any>(null);
    const [selectedVariantForPrice, setSelectedVariantForPrice] = useState<any>(null);
    const [priceMatrixModalOpen, setPriceMatrixModalOpen] = useState(false);
    const [selectedProductForPriceMatrix, setSelectedProductForPriceMatrix] = useState<any>(null);

    const openPriceModal = async (flatProduct: any) => {
        const product = await fetchFullProductById(flatProduct._id);

        if (!product) {
            return message.error("No se pudo obtener el producto completo");
        }

        setSelectedProductForPrice(product);
        setSelectedVariantForPrice({
            label: flatProduct.variant,
            variantKey: flatProduct.variantKey,
            variantes: flatProduct.variantes_obj || flatProduct.variantes || {},
            precio: flatProduct.precio
        });
        setPriceModalOpen(true);
    };

    const closePriceModal = () => {
        setSelectedProductForPrice(null);
        setSelectedVariantForPrice(null);
        setPriceModalOpen(false);
    };

    const openPriceMatrixModal = async (record: any) => {
        const sourceProduct = record?.productOriginal || record;
        const product = Array.isArray(sourceProduct?.sucursales)
            ? sourceProduct
            : await fetchFullProductById(sourceProduct?._id);

        if (!product) {
            return message.error("No se pudo obtener el producto completo");
        }

        setSelectedProductForPriceMatrix({
            ...product,
            tableVariants: Array.isArray(record?.children) ? record.children : []
        });
        setPriceMatrixModalOpen(true);
    };

    const closePriceMatrixModal = () => {
        setSelectedProductForPriceMatrix(null);
        setPriceMatrixModalOpen(false);
    };

    const groupCriteria = (group: any, products: any[]) => {
        //.log("Tabla productos: ",products );
        //console.log("Tabla Grupo: ",group );
        return products.filter(p => p.id_vendedor === group._id);
    };


    const groupProductsByBaseName = (products: any[]) => {
        const groups: { [key: string]: any } = {};

        products.forEach((product) => {
            if (selectedCategory !== 'all' && product.id_categoria !== selectedCategory) return;

            const baseName = product.nombre_producto;
            const productId = String(product._id?.$oid || product._id || baseName);

            if (searchText && !matchesAllSearchWords(`${baseName} ${product.variant || ""}`, searchText)) return;

            if (!groups[productId]) {
                groups[productId] = {
                    key: productId,
                    nombre_producto: baseName,
                    children: [],
                    totalStock: 0,
                    nombre_categoria: product.nombre_categoria,
                    productOriginal: product
                };
            }

            groups[productId].children.push(product);
            groups[productId].totalStock += product.stock;
        });

        return Object.values(groups);
    };

    const sortGroupedProducts = (products: any[], sort: ProductSort) => {
        if (!sort.field || !sort.direction) return products;

        const direction = sort.direction === "asc" ? 1 : -1;
        const getMinimumPrice = (product: any) => {
            const prices = (Array.isArray(product.children) ? product.children : [])
                .map((child: any) => Number(child?.precio))
                .filter((price: number) => Number.isFinite(price) && price > 0);
            return prices.length ? Math.min(...prices) : null;
        };

        const sortedProducts = products.map((product) => ({
            ...product,
            children: [...product.children].sort((left: any, right: any) => {
                const compareName = () => String(left.variant || "").localeCompare(String(right.variant || ""), "es", {
                    sensitivity: "base", numeric: true
                });
                if (sort.field === "name") return direction * compareName();
                const leftPrice = Number(left.precio);
                const rightPrice = Number(right.precio);
                const leftValid = Number.isFinite(leftPrice) && leftPrice > 0;
                const rightValid = Number.isFinite(rightPrice) && rightPrice > 0;
                if (!leftValid || !rightValid) return leftValid ? -1 : rightValid ? 1 : compareName();
                return direction * (leftPrice - rightPrice) || compareName();
            })
        }));
        return sortedProducts.sort((left: any, right: any) => {
            if (sort.field === "name") {
                return direction * String(left.nombre_producto || "").localeCompare(String(right.nombre_producto || ""), "es", {
                    sensitivity: "base"
                });
            }

            const leftPrice = getMinimumPrice(left);
            const rightPrice = getMinimumPrice(right);
            if (leftPrice === null && rightPrice === null) return 0;
            if (leftPrice === null) return 1;
            if (rightPrice === null) return -1;
            if (leftPrice === rightPrice) {
                return String(left.nombre_producto || "").localeCompare(String(right.nombre_producto || ""), "es", {
                    sensitivity: "base"
                });
            }
            return direction * (leftPrice - rightPrice);
        });
    };

    const applySortToAll = (field: Exclude<SortField, null>) => {
        setGlobalSort((current) => nextProductSort(current, field));
        setGroupSortOverrides({});
    };

    const applySortToGroup = (groupId: string, field: Exclude<SortField, null>) => {
        setGroupSortOverrides((current) => {
            const effectiveSort = current[groupId] || globalSort;
            return { ...current, [groupId]: nextProductSort(effectiveSort, field) };
        });
    };


    const columns = [
        {
            title: "Producto",
            dataIndex: 'nombre_producto',
            key: 'nombre_producto',
            render: (_: any, record: any) => {
                const isNew = record.isNew || record.productOriginal?.isNew;
                return (
                    <>
                        {record.variant ? `→ ${record.nombre_producto} - ${record.variant}` : record.nombre_producto}
                        {isNew && <span style={{ color: '#d4380d', fontWeight: 600, marginLeft: 8 }}>(Nuevo)</span>}
                    </>
                );
            }
        },
        {
            title: 'Stock actual',
            key: 'stock',
            render: (_: any, record: any) => record.variant ? (
                <Button type="link" onClick={() => openStockModal(record.variant, record)}>
                    {record.stock}
                </Button>

            ) : (
                <span>{record.totalStock}</span>
            )

        },
        {
            title: 'Precio Unitario',
            key: 'precio',
            render: (_: any, record: any) => record.variant ? (
                <Button
                    type="link"
                    onClick={(event) => {
                        event.stopPropagation();
                        openPriceModal(record);
                    }}
                >
                    {record.precio}
                </Button>
            ) : (
                <Button
                    type="link"
                    onClick={(event) => {
                        event.stopPropagation();
                        openPriceMatrixModal(record);
                    }}
                >
                    -
                </Button>
            )
        },
        {
            title: "Ingresos",
            key: "ingresos",
            render: (_: any, record: any) =>
                record.variant ? (
                    <Input
                        data-testid="stock-income-input"
                        value={incomeDraft[record.key]?.newStock?.stock ?? ''}
                        onChange={(e) => handleDraftIncomeChange(record, e.target.value)}
                        onClick={(event) => event.stopPropagation()}
                        placeholder="Ingresar cantidad"
                        type="number"
                        disabled={!selectedSeller}
                        title={!selectedSeller ? "Seleccione un vendedor para habilitar" : undefined}
                        onWheel={(e) => e.currentTarget.blur()} // ⛔️ Evita que el scroll afecte el input
                    />

                ) : null
        },
        {
            title: 'Categoría',
            dataIndex: 'nombre_categoria',
            key: 'nombre_categoria',
            render: (nombre_categoria: any) => nombre_categoria || "Sin categoría"
        },
        {/*
            title: "Info",
            key: "info",
            render: (_: any, record: any) => (
                record.variant && ( // solo mostrar botón en las variantes, no en el grupo principal
                    <Button onClick={() => openInfoModal(record)}>
                        <InfoCircleOutlined />
                    </Button>
                )
            )
        */},
        !isSeller && {
            title: "Agregar Variante",
            key: "addVariant",
            render: (_: any, record: any) =>
                !selectedSeller ? (
                    <Button disabled title="Seleccione un vendedor para habilitar" data-tour-id="stock-variant-create-action">
                        {record.variant ? <CopyOutlined /> : <PlusOutlined />}
                    </Button>
                ) : record.variant ? (
                    <Tooltip title="Abrir agregar variantes usando esta variante como referencia">
                        <Button
                            data-tour-id="stock-variant-create-action"
                            size="small"
                            onClick={(event) => {
                                event.stopPropagation();
                                openVariantModal(record, record.variantes_obj || record.variantes || null);
                            }}
                        >
                            <CopyOutlined />
                        </Button>
                    </Tooltip>
                ) : (
                    <Button
                        data-tour-id="stock-variant-create-action"
                        onClick={(event) => {
                            event.stopPropagation();
                            openVariantModal(record.productOriginal, null);
                        }}
                    >
                        <PlusOutlined />
                    </Button>
                )
        },

    ].filter(Boolean);


    const changeSearcher = (criteria: any) => {
        setSearcher(criteria);
    };


    useEffect(() => {
        const sucursalId = localStorage.getItem("sucursalId");

        // Base: productos que vienen desde el backend optimizado
        const updatedProducts = productsList
            .filter(p => p.sucursalId === sucursalId)
            .map(p => ({
                ...p,
                key: `${p._id}-${p.sucursalId}-${p.variante || 'base'}`,
                variant: p.variante,
                nombre_categoria: p.categoria
            }));

        // Nuevos productos creados desde el frontend
        const newProducts = JSON.parse(localStorage.getItem("newProducts") || "[]");
        newProducts.forEach((prod: any) => {
            prod.isNew = true;
            updatedProducts.push(prod);
        });

        // Nuevas variantes locales: las agregamos como si fueran combinaciones nuevas del producto base
        const newVariants = JSON.parse(localStorage.getItem("newVariants") || "[]");
        newVariants.forEach((variant: any) => {
            const base = updatedProducts.find(p =>
                p._id === variant.product?._id || p.product?._id === variant.product?._id
            );
            if (base) {
                const combinacionesFiltradas = variant.combinaciones.filter((c: any) => c.stock > 0);
                combinacionesFiltradas.forEach((combo: any) => {
                    updatedProducts.push({
                        ...base,
                        key: `${base._id}-${variant.sucursalId}-${combo.variantes.Tipo}-${combo.variantes.Color}`,
                        variant: Object.values(combo.variantes).join(" / "),
                        variantes_obj: combo.variantes,
                        precio: combo.precio,
                        stock: combo.stock,
                        isNew: true
                    });
                });
            }
        });

        setUpdatedProductsList(updatedProducts);
        const filteredProducts = updatedProducts.filter(product => {
            return (
                !searchText.trim() ||
                matchesAllSearchWords(`${product.nombre_producto || ""} ${product.variant || ""}`, searchText)
            );
        });

        const idsVigentes = new Set(sellersVigentes.map(v => String(v._id)));

        const groupedByVendedor = filteredProducts.reduce((acc, product) => {
            const idVendedor = String(product.id_vendedor);
            if (!idsVigentes.has(idVendedor)) return acc; // ❌ filtra vendedor no vigente

            const vendedor = product.vendedor || "Sin vendedor";
            if (!acc[vendedor]) acc[vendedor] = [];
            acc[vendedor].push(product);
            return acc;
        }, {} as Record<string, any[]>);

        const groups = Object.entries(groupedByVendedor).map(([vendedor, products]) => ({
            name: vendedor,
            products
        }));
        setTableGroup(groups);


    }, [productsList, searchText, sellersVigentes]);

    const loading = updatedProductsList.length === 0;
    return (
        <Spin spinning={loading} tip="Cargando productos...">
            {!isSeller && tableGroup.length > 0 && (
                <div
                    className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm"
                    style={{ marginBottom: 16 }}
                >
                    <span className="mr-1 text-sm font-semibold text-slate-700">Aplicar a todos:</span>
                    <Button size="small" onClick={() => applySortToAll("name")}>
                        {sortLabel("name", globalSort)}
                    </Button>
                    <Button size="small" onClick={() => applySortToAll("price")}>
                        {sortLabel("price", globalSort)}
                    </Button>
                    {globalSort.field && (
                        <span className="text-xs text-slate-500">Cada tabla conserva sus productos y su paginaciÃ³n.</span>
                    )}
                </div>
            )}
            {/*<ProductSearcher applySearcher={changeSearcher} />
            <div style={{ display: 'flex', justifyContent: 'center', gap: 16, flexWrap: 'wrap', marginBottom: 20 }}>
                <Input
                    placeholder="Buscar producto o variante..."
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    style={{ width: 300 }}
                    allowClear
                />
                <Select
                    value={selectedCategory}
                    onChange={setSelectedCategory}
                    style={{ width: 240 }}
                >
                    <Select.Option value="all">Todas las categorías</Select.Option>
                    {categories.map(cat => (
                        <Select.Option key={cat._id} value={cat._id}>
                            {cat.categoria}
                        </Select.Option>
                    ))}
                </Select>
            </div>
            */}
            {tableGroup
                .filter(group => group.products && group.products.length > 0)
                .map((group, i) => {
                    const groupSort = groupSortOverrides[group.name] || globalSort;
                    const groupedProducts = sortGroupedProducts(groupProductsByBaseName(group.products), groupSort);

                    if (groupedProducts.length === 0) return null;

                    return (
                        <div key={i} data-testid="stock-group-section">
                            <h2 style={{ textAlign: 'left', marginTop: 30, display: 'flex', alignItems: 'center', gap: 8 }}>
                                <span data-testid="stock-group-name">{group.name}</span>
                                <span style={{
                                    backgroundColor: "#f0f0f0",
                                    borderRadius: "12px",
                                    padding: "2px 10px",
                                    fontSize: "0.8rem",
                                    fontWeight: 500
                                }} data-testid="stock-group-total">
            {group.products.reduce((sum, p) => sum + (p.stock ?? 0), 0)}
          </span>
                                <span className="ml-auto flex flex-wrap items-center gap-2" style={{ fontSize: 12, fontWeight: 400 }}>
                                    <span className="text-slate-500">Ordenar:</span>
                                    <Button size="small" onClick={() => applySortToGroup(group.name, "name")}>
                                        {sortLabel("name", groupSort)}
                                    </Button>
                                    <Button size="small" onClick={() => applySortToGroup(group.name, "price")}>
                                        {sortLabel("price", groupSort)}
                                    </Button>
                                </span>
                            </h2>

                            <div data-testid="stock-group-table">
                                <Table
                                    className="stock-products-table"
                                    columns={columns}
                                    dataSource={groupedProducts}
                                    rowClassName={(record) =>
                                        record.variant && incomeDraft[record.key]?.newStock?.stock
                                            ? "bg-green-50 border-l-4 border-green-500"
                                            : ""
                                    }
                                    expandable={{
                                        expandedRowKeys,
                                        onExpand: (expanded, record) => {
                                            setExpandedRowKeys(
                                                expanded
                                                    ? [...expandedRowKeys, record.key]
                                                    : expandedRowKeys.filter((key) => key !== record.key)
                                            );
                                        },
                                        expandRowByClick: true,
                                    }}
                                    pagination={{
                                        pageSize: 10,
                                        showSizeChanger: true,
                                        pageSizeOptions: ['5', '10', '20', '50'],
                                        showTotal: (total, range) => `${range[0]}-${range[1]} de ${total} productos`
                                    }}
                                    scroll={{ x: 820 }}
                                    rowKey="key"
                                    onRow={(record) => ({
                                        onClick: () => {
                                            if (record?.variant) {
                                                openInfoModal(record);
                                            }
                                        },
                                        style: record?.variant ? { cursor: "pointer" } : undefined,
                                    })}
                                />
                            </div>
                        </div>
                    );
                })}

            {tableGroup.filter(group => group.products && group.products.length > 0).length === 0 && (
                <p data-testid="stock-empty-state">No hay grupos de productos.</p>
            )}

            {/* Modales */}
            <AddVariantModal
                visible={variantModalOpen}
                onCancel={closeVariantModal}
                group={{
                    id: selectedProduct?._id,
                    name: selectedProduct?.nombre_producto,
                    product: selectedProduct,
                    referenceCombination: selectedReferenceCombination
                }}
                onAdd={handleVariantAdded}
            />
            <StockPerBranchModal
                visible={stockModalOpen}
                onClose={closeStockModal}
                variantName={selectedVariantName}
                producto={selectedProductForStock}
            />
            <PricePerBranchModal
                visible={priceModalOpen}
                onClose={closePriceModal}
                variantData={selectedVariantForPrice}
                producto={selectedProductForPrice}
                onRefresh={onUpdateProducts}
            />
            <ProductPriceMatrixModal
                visible={priceMatrixModalOpen}
                onClose={closePriceMatrixModal}
                producto={selectedProductForPriceMatrix}
                onRefresh={onUpdateProducts}
            />
            <VariantInfoModal
                visible={infoModalOpen}
                onClose={closeInfoModal}
                rowRecord={selectedProductInfo}
                onUpdateProducts={onUpdateProducts}
                showDeleteButton={false}
            />
        </Spin>
    );
};

export default ProductTable;
