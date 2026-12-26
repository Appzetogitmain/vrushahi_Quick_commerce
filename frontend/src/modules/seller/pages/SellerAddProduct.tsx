import React, { useState, useEffect } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { uploadImage, uploadImages } from "../../../services/api/uploadService";
import {
  validateImageFile,
  createImagePreview,
  compressImage,
} from "../../../utils/imageUpload";
import {
  createProduct,
  updateProduct,
  getProductById,
  ProductVariation,
} from "../../../services/api/productService";
import {
  getCategories,
  getSubcategories,
  getSubSubCategories,
  createSellerCategory,
  createSellerSubcategory,
  Category,
  SubCategory,
  SubSubCategory,
} from "../../../services/api/categoryService";
import { getActiveTaxes, Tax } from "../../../services/api/taxService";
import { getBrands, Brand } from "../../../services/api/brandService";
import {
  getHeaderCategoriesPublic,
  HeaderCategory,
} from "../../../services/api/headerCategoryService";
import { useToast } from "../../../context/ToastContext";
import ProductWizard from "../components/ProductWizard";
import { BulkUploadProductModal } from "../components/BulkUploadProductModal";
import { Upload } from "lucide-react";

export default function SellerAddProduct() {
  const navigate = useNavigate();
  const { id } = useParams();
  // Admins edit products on this page too, but only sellers may create
  // categories from here; admins have their own Category page.
  const isAdmin = useLocation().pathname.startsWith("/admin");
  const listPath = isAdmin ? "/admin/product/list" : "/seller/product/list";
  const { showToast } = useToast();
  
  const [formData, setFormData] = useState({
    productName: "",
    headerCategory: "",
    category: "",
    subcategory: "",
    subSubCategory: "",
    publish: "Yes",
    popular: "No",
    dealOfDay: "No",
    brand: "", // free-text brand name entered by the seller
    expiryDate: "", // optional; required for grocery products
    tags: "",
    smallDescription: "",
    description: "",
    seoTitle: "",
    seoKeywords: "",
    seoImageAlt: "",
    seoDescription: "",
    variationType: "",
    manufacturer: "",
    madeIn: "",
    tax: "",
    isReturnable: "No",
    maxReturnDays: "",
    fssaiLicNo: "",
    totalAllowedQuantity: "10",
    mainImageUrl: "",
    galleryImageUrls: [] as string[],
    // New Fields
    price: "",
    compareAtPrice: "",
    stock: "",
    costPrice: "",
    minOrderQuantity: "1",
    maxOrderLimit: "0",
    sku: "",
    drugLicNo: "",
    storageInstructions: "",
    cutType: "",
    freshnessLevel: "",
    prescriptionRequired: false,
    warranty: "",
    specs: "",
    sizeChartUrl: "",
    shelfLife: "",
    netQuantity: "",
    attributes: {} as any,
  });

  const [variations, setVariations] = useState<ProductVariation[]>([]);
  // Pricing-step values as loaded, to detect if the seller changed MRP/selling price there
  const [loadedPricing, setLoadedPricing] = useState<{ price: string; compareAtPrice: string } | null>(null);
  const [variationForm, setVariationForm] = useState({
    title: "",
    price: "",
    discPrice: "0",
    stock: "0",
    status: "Available" as "Available" | "Sold out" | "In stock",
    imageFile: null as File | null,
    imagePreview: "",
  });

  const [mainImageFile, setMainImageFile] = useState<File | null>(null);
  const [mainImagePreview, setMainImagePreview] = useState<string>("");
  const [galleryImageFiles, setGalleryImageFiles] = useState<File[]>([]);
  const [galleryImagePreviews, setGalleryImagePreviews] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [isBulkUploadModalOpen, setIsBulkUploadModalOpen] = useState(false);

  const [categories, setCategories] = useState<Category[]>([]);
  const [subcategories, setSubcategories] = useState<SubCategory[]>([]);
  const [subSubCategories, setSubSubCategories] = useState<SubSubCategory[]>([]);
  const [taxes, setTaxes] = useState<Tax[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [headerCategories, setHeaderCategories] = useState<HeaderCategory[]>([]);
  // Fetch initial data
  useEffect(() => {
    const fetchData = async () => {
      // Each dropdown is loaded independently: a failure in one request
      // (e.g. an auth-protected one) must not blank out the others.
      const [catRes, taxRes, brandRes, headerRes] = await Promise.allSettled([
        getCategories(),
        getActiveTaxes(),
        getBrands(),
        getHeaderCategoriesPublic(),
      ]);

      if (catRes.status === "fulfilled" && catRes.value.success) {
        setCategories(catRes.value.data);
      } else if (catRes.status === "rejected") {
        console.error("Error fetching categories:", catRes.reason);
      }

      if (taxRes.status === "fulfilled" && taxRes.value.success) {
        setTaxes(taxRes.value.data);
      } else if (taxRes.status === "rejected") {
        console.error("Error fetching taxes:", taxRes.reason);
      }

      if (brandRes.status === "fulfilled" && brandRes.value.success) {
        setBrands(brandRes.value.data);
      } else if (brandRes.status === "rejected") {
        console.error("Error fetching brands:", brandRes.reason);
      }

      if (headerRes.status === "fulfilled") {
        if (Array.isArray(headerRes.value)) {
          setHeaderCategories(
            headerRes.value.filter((hc) => hc.status === "Published")
          );
        }
      } else {
        console.error("Error fetching header categories:", headerRes.reason);
      }
    };
    fetchData();
  }, []);

  // Fetch product for edit
  useEffect(() => {
    if (id) {
      const fetchProduct = async () => {
        try {
          const response = await getProductById(id);
          if (response.success && response.data) {
            const product = response.data;
            setFormData({
              ...formData,
              productName: product.productName,
              headerCategory: (product.headerCategoryId as any)?._id || product.headerCategoryId || "",
              category: (product.category as any)?._id || product.categoryId || "",
              subcategory: (product.subcategory as any)?._id || product.subcategory || "",
              subSubCategory: (product.subSubCategory as any)?._id || (product as any).subSubCategory || "",
              publish: product.publish ? "Yes" : "No",
              popular: product.popular ? "Yes" : "No",
              dealOfDay: product.dealOfDay ? "Yes" : "No",
              brand: (product as any).brandName || (product.brand as any)?.name || "",
              expiryDate: (product as any).expiryDate
                ? new Date((product as any).expiryDate).toISOString().split("T")[0]
                : "",
              tags: product.tags?.join(", ") || "",
              smallDescription: product.smallDescription || "",
              description: product.description || "",
              seoTitle: product.seoTitle || "",
              seoKeywords: product.seoKeywords || "",
              seoImageAlt: product.seoImageAlt || "",
              seoDescription: product.seoDescription || "",
              variationType: product.variationType || "",
              manufacturer: product.manufacturer || "",
              madeIn: product.madeIn || "",
              tax: (product.tax as any)?._id || product.tax || (product as any).taxId || "",
              isReturnable: product.isReturnable ? "Yes" : "No",
              maxReturnDays: product.maxReturnDays?.toString() || "",
              fssaiLicNo: product.fssaiLicNo || "",
              totalAllowedQuantity: product.totalAllowedQuantity?.toString() || "10",
              mainImageUrl: product.mainImageUrl || product.mainImage || "",
              galleryImageUrls: product.galleryImages || product.galleryImageUrls || [],
              // New fields
              price: product.discPrice?.toString() || product.variations?.[0]?.discPrice?.toString() || "",
              compareAtPrice: product.price?.toString() || product.variations?.[0]?.price?.toString() || "",
              stock: product.stock?.toString() || product.variations?.[0]?.stock?.toString() || "",
              costPrice: (product as any).costPrice?.toString() || "",
              minOrderQuantity: (product as any).minOrderQuantity?.toString() || "1",
              maxOrderLimit: (product as any).maxOrderLimit?.toString() || "0",
              sku: product.sku || "",
              drugLicNo: (product as any).drugLicNo || "",
              storageInstructions: (product as any).storageInstructions || "",
              cutType: (product as any).cutType || "",
              freshnessLevel: (product as any).freshnessLevel || "",
              prescriptionRequired: (product as any).prescriptionRequired || false,
              warranty: (product as any).warranty || "",
              specs: (product as any).specs || "",
              sizeChartUrl: (product as any).sizeChartUrl || "",
              shelfLife: (product as any).shelfLife || "",
              netQuantity: (product as any).netQuantity || "",
              attributes: (product as any).attributes || {},
            });
            // The server stores a variant's name as 'value'; this form edits it as 'title'
            setVariations(
              (product.variations || []).map((v: any) => ({ ...v, title: v.title || v.value || "" }))
            );
            setLoadedPricing({
              price: product.discPrice?.toString() || product.variations?.[0]?.discPrice?.toString() || "",
              compareAtPrice: product.price?.toString() || product.variations?.[0]?.price?.toString() || "",
            });
            setMainImagePreview(product.mainImageUrl || product.mainImage || "");
            setGalleryImagePreviews(product.galleryImages || product.galleryImageUrls || []);
          }
        } catch (err) {
          showToast("Failed to fetch product details", "error");
        }
      };
      fetchProduct();
    }
  }, [id]);

  // Dependent dropdowns
  useEffect(() => {
    const fetchSubs = async () => {
      if (formData.category) {
        const res = await getSubcategories(formData.category);
        if (res.success) setSubcategories(res.data);
      } else {
        setSubcategories([]);
      }
    };
    fetchSubs();
  }, [formData.category]);

  useEffect(() => {
    const fetchSubSubs = async () => {
      if (formData.subcategory) {
        const res = await getSubSubCategories(formData.subcategory);
        if (res.success) setSubSubCategories(res.data);
      } else {
        setSubSubCategories([]);
      }
    };
    fetchSubSubs();
  }, [formData.subcategory]);

  // Seller creates a new category under the selected header category, then
  // it is auto-selected. Returns an error message string on failure, else null.
  const handleCreateCategory = async (name: string): Promise<string | null> => {
    if (!formData.headerCategory) return "Please select a header category first";
    if (!name.trim()) return "Please enter a category name";
    try {
      const res = await createSellerCategory({
        name: name.trim(),
        headerCategoryId: formData.headerCategory,
      });
      if (res.success && res.data) {
        const created = res.data as any;
        setCategories((prev) =>
          prev.some((c) => c._id === created._id) ? prev : [...prev, created]
        );
        setFormData((prev) => ({
          ...prev,
          category: created._id,
          subcategory: "",
          subSubCategory: "",
        }));
        return null;
      }
      return res.message || "Failed to create category";
    } catch (err: any) {
      return err?.response?.data?.message || "Failed to create category";
    }
  };

  // Seller creates a new sub-category under the selected category.
  const handleCreateSubcategory = async (name: string): Promise<string | null> => {
    if (!formData.category) return "Please select a category first";
    if (!name.trim()) return "Please enter a sub-category name";
    try {
      const res = await createSellerSubcategory({
        name: name.trim(),
        categoryId: formData.category,
      });
      if (res.success && res.data) {
        const created = res.data as any;
        setSubcategories((prev) =>
          prev.some((c) => c._id === created._id) ? prev : [...prev, created]
        );
        setFormData((prev) => ({
          ...prev,
          subcategory: created._id,
          subSubCategory: "",
        }));
        return null;
      }
      return res.message || "Failed to create sub-category";
    } catch (err: any) {
      return err?.response?.data?.message || "Failed to create sub-category";
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    let finalValue = value;
    if (type === 'number') {
      if (/^0+$/.test(value)) {
        finalValue = '0';
      } else if (/^0\d/.test(value)) {
        finalValue = value.replace(/^0+/, '');
      }
    }
    setFormData((prev) => {
      const newData = { ...prev, [name]: finalValue };
      if (name === "headerCategory") {
        newData.category = "";
        newData.subcategory = "";
        newData.subSubCategory = "";
      } else if (name === "category") {
        newData.subcategory = "";
        newData.subSubCategory = "";
      } else if (name === "subcategory") {
        newData.subSubCategory = "";
      }
      return newData;
    });
  };

  const handleMainImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validation = validateImageFile(file);
    if (!validation.valid) {
      showToast(validation.error || "Invalid image", "error");
      return;
    }

    try {
      const compressed = await compressImage(file);
      setMainImageFile(compressed);
      const preview = await createImagePreview(compressed);
      setMainImagePreview(preview);
    } catch (error) {
      showToast("Failed to process main image", "error");
    }
  };

  const handleGalleryImagesChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const currentCount = galleryImageFiles.length + formData.galleryImageUrls.length;
    const MAX_GALLERY_IMAGES = 5;

    if (currentCount + files.length > MAX_GALLERY_IMAGES) {
      showToast(`You can upload a maximum of ${MAX_GALLERY_IMAGES} gallery images`, "error");
      const allowedCount = Math.max(0, MAX_GALLERY_IMAGES - currentCount);
      if (allowedCount === 0) return;
      files.splice(allowedCount); // Only keep allowed number of files
    }

    try {
      const compressedFiles = await Promise.all(
        files.map(file => {
          if (validateImageFile(file).valid) return compressImage(file);
          return null;
        })
      );
      
      const validFiles = compressedFiles.filter(f => f !== null) as File[];
      setGalleryImageFiles(prev => [...prev, ...validFiles]);
      
      const previews = await Promise.all(validFiles.map(f => createImagePreview(f)));
      setGalleryImagePreviews(prev => [...prev, ...previews]);
    } catch (error) {
      showToast("Failed to process gallery images", "error");
    }
  };

  const removeGalleryImage = (index: number) => {
    setGalleryImageFiles(prev => prev.filter((_, i) => i !== index));
    setGalleryImagePreviews(prev => prev.filter((_, i) => i !== index));
    setFormData(prev => ({
        ...prev,
        galleryImageUrls: prev.galleryImageUrls.filter((_, i) => i !== index)
    }));
  };

  const handleRemoveMainImage = () => {
    setMainImageFile(null);
    setMainImagePreview("");
    setFormData(prev => ({
      ...prev,
      mainImageUrl: "",
    }));
  };

  const addVariation = () => {
    const price = parseFloat(variationForm.price);
    const stock = parseInt(variationForm.stock);

    if (!variationForm.title || !variationForm.price) {
      showToast("Title and Price are required", "error");
      return;
    }

    if (price <= 0) {
      showToast("Price must be greater than 0", "error");
      return;
    }

    if (stock <= 0) {
      showToast("Stock must be greater than 0", "error");
      return;
    }

    const newVar: ProductVariation = {
      title: variationForm.title,
      color: "",
      size: "",
      price: parseFloat(variationForm.price),
      discPrice: parseFloat(variationForm.discPrice || "0"),
      stock: parseInt(variationForm.stock || "0"),
      status: variationForm.status,
      imageFile: variationForm.imageFile,
      imagePreview: variationForm.imagePreview,
    };
    setVariations([...variations, newVar]);
    setVariationForm({
      title: "",
      price: "",
      discPrice: "0",
      stock: "0",
      status: "Available",
      imageFile: null,
      imagePreview: "",
    });
  };

  const removeVariation = (index: number) => {
    setVariations(prev => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent, forcePublishValue?: string) => {
    e.preventDefault();
    if (!formData.productName.trim()) {
      showToast("Product name is required", "error");
      return;
    }
    if (!/[a-zA-Z0-9]/.test(formData.productName)) {
      showToast("Product name must contain at least one letter or number", "error");
      return;
    }
    // Expiry date is required for grocery products
    {
      const selHeader = headerCategories.find((h: any) => h._id === formData.headerCategory);
      const selCategoryName = categories.find((c: any) => c._id === formData.category)?.name || "";
      const isGrocery = [(selHeader as any)?.name, (selHeader as any)?.slug, selCategoryName]
        .some((v: any) => (v || "").toLowerCase().includes("grocer"));
      if (isGrocery && !formData.expiryDate) {
        showToast("Expiry date is required for grocery products", "error");
        return;
      }
    }
    if (formData.manufacturer && !/[a-zA-Z0-9]/.test(formData.manufacturer)) {
      showToast("Manufacturer name must contain at least one letter or number", "error");
      return;
    }
    if (formData.madeIn && !/^[a-zA-Z\s]+$/.test(formData.madeIn)) {
      showToast("Country of Origin should only contain alphabetic characters", "error");
      return;
    }
    if (formData.isReturnable === "Yes" && !formData.maxReturnDays) {
      showToast("Please provide the return period in days", "error");
      return;
    }
    if (variations.length === 0) {
      showToast("Add at least one variation", "error");
      return;
    }

    // Validate minimum one image is uploaded (either cover image or in variations)
    const hasCoverImage = !!mainImageFile || !!formData.mainImageUrl;
    const hasVariationImage = variations.some((v) => !!v.imageFile || !!v.image);
    if (!hasCoverImage && !hasVariationImage) {
      showToast("At least one product image is required (either a Cover Image or on at least one Variation)!", "error");
      return;
    }

    // If MRP / Selling Price were edited in the Pricing step, apply them to the
    // first variation (the product's displayed/charged price comes from variations)
    const pricingChanged =
      !!loadedPricing &&
      (formData.price !== loadedPricing.price ||
      formData.compareAtPrice !== loadedPricing.compareAtPrice);
    const mrp = parseFloat(formData.compareAtPrice);
    const selling = parseFloat(formData.price);
    const applyPricing = pricingChanged && mrp > 0;
    if (applyPricing && selling > mrp) {
      showToast("Selling price cannot be greater than MRP", "error");
      return;
    }

    // Cost price must not be above the price the customer actually pays
    const mainVariation = variations[0];
    const finalSellingPrice = applyPricing
      ? (selling > 0 ? selling : mrp)
      : (Number(mainVariation.discPrice) > 0 ? Number(mainVariation.discPrice) : Number(mainVariation.price));
    if (parseFloat(formData.costPrice) > finalSellingPrice) {
      showToast(
        `Cost price (₹${formData.costPrice}) must be less than or equal to the selling price (₹${finalSellingPrice}) of "${mainVariation.title || "the first variation"}"`,
        "error"
      );
      return;
    }

    setUploading(true);
    try {
      let mainImageUrl = formData.mainImageUrl;
      let galleryImageUrls = [...formData.galleryImageUrls];

      if (mainImageFile) {
        const res = await uploadImage(mainImageFile, "products");
        mainImageUrl = res.secureUrl;
      }

      if (galleryImageFiles.length > 0) {
        const res = await uploadImages(galleryImageFiles, "products/gallery");
        galleryImageUrls = [...galleryImageUrls, ...res.map(r => r.secureUrl)];
      }

      // Parallel upload of variation images and sanitization
      const updatedVariations = await Promise.all(
        variations.map(async (v) => {
          let imageUrl = v.image || "";
          if (v.imageFile) {
            const res = await uploadImage(v.imageFile, "products/variations");
            imageUrl = res.secureUrl;
          }
          return {
            // Existing variants must keep their id: carts and orders refer to it
            ...((v as any)._id ? { _id: (v as any)._id } : {}),
            ...((v as any).name ? { name: (v as any).name } : {}),
            title: v.title,
            color: v.color || "",
            size: v.size || "",
            price: v.price,
            discPrice: v.discPrice,
            stock: v.stock,
            status: v.status,
            sku: v.sku,
            image: imageUrl, // Save variation image URL
          };
        })
      );

      if (applyPricing) {
        updatedVariations[0] = {
          ...updatedVariations[0],
          price: mrp,
          discPrice: selling > 0 ? selling : 0,
        };
      }

      const isPublish = forcePublishValue ? forcePublishValue === "Yes" : formData.publish === "Yes";

      const productData = {
        productName: formData.productName,
        tags: formData.tags.split(",").map(t => t.trim()).filter(Boolean),
        publish: isPublish,
        popular: formData.popular === "Yes",
        dealOfDay: formData.dealOfDay === "Yes",
        price: updatedVariations[0].price,
        discPrice: updatedVariations[0].discPrice,
        stock: updatedVariations.reduce((acc, curr) => acc + (curr.stock || 0), 0),
        taxId: formData.tax || (id ? null : undefined), // null removes the tax when editing
        headerCategoryId: formData.headerCategory || undefined,
        categoryId: formData.category || undefined,
        subcategoryId: formData.subcategory || undefined,
        subSubCategory: formData.subSubCategory || undefined, // Note: Backend expects subSubCategory
        brandName: formData.brand?.trim() || undefined,
        brandId: undefined, // brand is now free-text; no longer a managed reference
        expiryDate: formData.expiryDate || undefined,
        isReturnable: formData.isReturnable === "Yes",
        maxReturnDays: formData.maxReturnDays ? parseInt(formData.maxReturnDays) : undefined,
        totalAllowedQuantity: parseInt(formData.totalAllowedQuantity || "10"),
        mainImageUrl,
        galleryImageUrls,
        variations: updatedVariations,
        // Description and extra fields
        smallDescription: formData.smallDescription || undefined,
        description: formData.description || undefined,
        manufacturer: formData.manufacturer || undefined,
        madeIn: formData.madeIn || undefined,
        fssaiLicNo: formData.fssaiLicNo || undefined,
        // Modern Dashboard fields
        costPrice: formData.costPrice ? parseFloat(formData.costPrice) : (id ? null : undefined), // null clears a saved cost price
        minOrderQuantity: parseInt(formData.minOrderQuantity || "1"),
        maxOrderLimit: parseInt(formData.maxOrderLimit || "0"),
        sku: formData.sku || undefined,
        drugLicNo: formData.drugLicNo || undefined,
        storageInstructions: formData.storageInstructions || undefined,
        cutType: formData.cutType || undefined,
        freshnessLevel: formData.freshnessLevel || undefined,
        prescriptionRequired: formData.prescriptionRequired,
        warranty: formData.warranty || undefined,
        specs: formData.specs || undefined,
        sizeChartUrl: formData.sizeChartUrl || undefined,
        shelfLife: formData.shelfLife || undefined,
        netQuantity: formData.netQuantity || undefined,
        attributes: formData.attributes,
      };

      const res = id ? await updateProduct(id, productData) : await createProduct(productData);
      if (res.success) {
        showToast(id ? "Product updated!" : "Product published!", "success");
        navigate(listPath);
      } else {
        showToast(res.message, "error");
      }
    } catch (err: any) {
      let errorMessage = err.response?.data?.message || err.message || "An error occurred";
      if (typeof errorMessage === 'string' && errorMessage.includes('"message":')) {
        try {
          errorMessage = JSON.parse(errorMessage).message;
        } catch (e) {
          // ignore
        }
      }
      showToast(errorMessage, "error");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="min-h-screen bg-neutral-50/50 pb-12">
      {!id && (
        <div className="max-w-4xl mx-auto pt-6 px-4 sm:px-6 lg:px-8 flex justify-end">
          <button
            onClick={() => setIsBulkUploadModalOpen(true)}
            className="inline-flex items-center px-4 py-2 text-sm font-medium text-white bg-orange-600 border border-transparent rounded-md shadow-sm hover:bg-orange-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-orange-500"
          >
            <Upload className="w-4 h-4 mr-2" />
            Bulk Upload
          </button>
        </div>
      )}

      <ProductWizard
        formData={formData}
        setFormData={setFormData}
        handleChange={handleChange}
        onSubmit={handleSubmit}
        categories={categories}
        subcategories={subcategories}
        subSubCategories={subSubCategories}
        onCreateCategory={isAdmin ? undefined : handleCreateCategory}
        onCreateSubcategory={isAdmin ? undefined : handleCreateSubcategory}
        brands={brands}
        taxes={taxes}
        headerCategories={headerCategories}
        uploading={uploading}
        mainImagePreview={mainImagePreview}
        galleryImagePreviews={galleryImagePreviews}
        handleMainImageChange={handleMainImageChange}
        handleGalleryImagesChange={handleGalleryImagesChange}
        removeGalleryImage={removeGalleryImage}
        variations={variations}
        setVariations={setVariations}
        variationForm={variationForm}
        setVariationForm={setVariationForm}
        addVariation={addVariation}
        removeVariation={removeVariation}
        handleRemoveMainImage={handleRemoveMainImage}
        isEdit={!!id}
        onCancel={() => navigate(listPath)}
      />

      <BulkUploadProductModal
        isOpen={isBulkUploadModalOpen}
        onClose={() => setIsBulkUploadModalOpen(false)}
        onSuccess={() => {
          setIsBulkUploadModalOpen(false);
          showToast("Products uploaded successfully!", "success");
          navigate(listPath);
        }}
      />
    </div>
  );
}
