import type { ProductCardData } from "@/components/advisor/ProductCard";
import type { ProductData } from "@/components/website/ProductDrawer";
import { normalizeProductPurchaseLinks } from "@/lib/product-links";

/** 产品介绍兜底：后台未维护介绍时，用类目/功效/核心成分拼出客观的产品简介 */
export function buildProductIntro(product: ProductCardData): string {
    const provided = product.description?.trim();
    if (provided) return provided;
    const category = product.category?.trim() || "护肤";
    const parts = [`${product.name}是一款${category}类护肤产品`];
    if (product.benefits?.length) parts.push(`主打${product.benefits.join("、")}`);
    if (product.keyIngredients?.length) parts.push(`核心成分包含${product.keyIngredients.join("、")}`);
    return `${parts.join("，")}。`;
}

/** 报告推荐产品 → 产品详情抽屉数据结构 */
export function toDrawerProduct(product: ProductCardData): ProductData {
    const imageUrls = [product.image, ...(product.images ?? [])].filter(
        (url, index, arr): url is string =>
            typeof url === "string" && url.trim().length > 0 && arr.indexOf(url) === index,
    );
    const purchaseLinks = normalizeProductPurchaseLinks(product.purchaseLinks, product.affiliateLinks).flatMap(
        (link) => (link.url ? [{ id: link.platformKey, platform: link.platform, url: link.url }] : []),
    );
    return {
        id: product.id,
        name: product.name,
        nameEn: "",
        slug: product.id,
        description: buildProductIntro(product),
        price: product.price,
        capacity: product.capacity ?? undefined,
        origin: product.origin ?? "",
        purchaseLinks,
        images: imageUrls.map((url) => ({ url, alt: product.name })),
        category: { name: product.category || "护肤" },
        ingredients: product.ingredients ?? (product.keyIngredients?.length ? product.keyIngredients.join("、") : undefined),
        usage: product.howToUse ?? undefined,
        benefits: product.benefits ?? [],
        reason: product.reason,
        dimensionLink: product.dimensionLink ?? null,
    };
}
