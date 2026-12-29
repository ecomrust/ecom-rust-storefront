export const productPath = (slug: string) => `/products/${encodeURIComponent(slug)}`;

export const categoryPath = (permalink: string) => `/c/${permalink.split("/").map(encodeURIComponent).join("/")}`;
