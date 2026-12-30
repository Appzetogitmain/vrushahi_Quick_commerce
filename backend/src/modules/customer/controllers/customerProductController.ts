import { Request, Response } from "express";
import Product from "../../../models/Product";
import Category from "../../../models/Category";
import SubCategory from "../../../models/SubCategory";
import mongoose from "mongoose";
import HeaderCategory from "../../../models/HeaderCategory";
import HomeSection from "../../../models/HomeSection";
import { findSellersWithinRange, getApprovedSellerIds } from "../../../utils/locationHelper";
import { populateProductsSubcategory } from "../../../utils/productHelper";
import { getClosedShopProducts } from "../../../utils/shopStatus";
import { preparePreviewImage } from "./shareController";

// Which of the products in ?ids=a,b belong to a shop that is closed right now (public)
export const getClosedShops = async (req: Request, res: Response) => {
  try {
    const ids = String(req.query.ids || "").split(",").filter(Boolean);
    return res.status(200).json({ success: true, data: await getClosedShopProducts(ids) });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: "Error checking shop status",
      error: error.message,
    });
  }
};

// Get products with filtering options (public)
export const getProducts = async (req: Request, res: Response) => {
  try {
    const {
      category,
      subcategory,
      search,
      page = 1,
      limit = 20,
      sort,
      minPrice,
      maxPrice,
      brand,
      minDiscount,
      latitude, // User location latitude
      longitude, // User location longitude
    } = req.query;

    const query: any = {
      status: "Active",
      publish: true,
      // Products of sellers who are not approved are never shown
      seller: { $in: await getApprovedSellerIds() },
      // Exclude shop-by-store-only products from category pages
      $or: [
        { isShopByStoreOnly: { $ne: true } },
        { isShopByStoreOnly: { $exists: false } },
      ],
    };

    // Location: get nearby seller IDs to mark products as available vs "Coming Soon"
    const userLat = latitude ? parseFloat(latitude as string) : null;
    const userLng = longitude ? parseFloat(longitude as string) : null;

    let nearbySellerIds: mongoose.Types.ObjectId[] = [];
    if (userLat && userLng && !isNaN(userLat) && !isNaN(userLng)) {
      nearbySellerIds = await findSellersWithinRange(userLat, userLng);
    }
    // Note: If no location given, nearbySellerIds stays empty.
    // Products will still be returned but marked isAvailable: false. 
    // The UI can decide how to present that.

    // Do not filter by nearby seller here: show all matching products and mark isAvailable by radius

    // Helper to resolve category/subcategory ID from slug or ID
    const resolveId = async (
      model: any,
      value: string,
      modelName: string = ""
    ) => {
      if (mongoose.Types.ObjectId.isValid(value)) return value;

      // Build query - only check status if model has status field (Category has it, SubCategory might not)
      const baseQuery: any = {};
      if (modelName === "Category") {
        baseQuery.status = "Active";
      }

      // Try exact slug match first
      let item = await model
        .findOne({ ...baseQuery, slug: value })
        .select("_id")
        .lean();
      if (item) return item._id;

      // Try case-insensitive slug match
      item = await model
        .findOne({
          ...baseQuery,
          slug: { $regex: new RegExp(`^${value}$`, "i") },
        })
        .select("_id")
        .lean();
      if (item) return item._id;

      // Try name match as fallback (case-insensitive) - replace hyphens/underscores with spaces
      let namePattern = value.replace(/[-_]/g, " ");
      item = await model
        .findOne({
          ...baseQuery,
          name: { $regex: new RegExp(`^${namePattern}$`, "i") },
        })
        .select("_id")
        .lean();
      if (item) return item._id;

      // Special handling for Category and "and" -> "&"
      if (modelName === "Category" && value.includes("and")) {
         const withAmpersand = value.replace(/-and-/g, " & ").replace(/-/g, " ");
         item = await model
           .findOne({
             ...baseQuery,
             name: { $regex: new RegExp(`^${withAmpersand}$`, "i") },
           })
           .select("_id")
           .lean();
         if (item) return item._id;
      }

      return null;
    };

    if (category) {
      // First check if it's a standard Category
      const categoryId = await resolveId(
        Category,
        category as string,
        "Category"
      );
      
      if (categoryId) {
        query.category = categoryId;
      } else {
        // If not found in Category, check if it's a HeaderCategory
        let hCategoryId;
        if (mongoose.Types.ObjectId.isValid(category as string)) {
          hCategoryId = category;
        } else {
          const hb = await HeaderCategory.findOne({
            slug: { $regex: new RegExp(`^${category as string}$`, "i") },
            status: "Published"
          }).select("_id").lean();
          if (hb) hCategoryId = hb._id;
        }

        if (hCategoryId) {
          // Find all active root categories under this header
          const subCats = await Category.find({
            headerCategoryId: hCategoryId,
            status: "Active",
            parentId: null
          }).select("_id").lean();
          
          if (subCats.length > 0) {
            query.category = { $in: subCats.map(c => c._id) };
          }
        } else {
          // If neither found, check if it's a HomeSection slug
          const section = await HomeSection.findOne({
            slug: { $regex: new RegExp(`^${category as string}$`, "i") },
            isActive: true
          }).lean();

          if (section) {
            const sectionQueryOR: any[] = [];
            if (section.categories && section.categories.length > 0) {
              sectionQueryOR.push({ category: { $in: section.categories } });
            }
            if (section.subCategories && section.subCategories.length > 0) {
              sectionQueryOR.push({ subcategory: { $in: section.subCategories } });
            }
            if (section.products && section.products.length > 0) {
              sectionQueryOR.push({ _id: { $in: section.products } });
            }

            if (sectionQueryOR.length > 0) {
              query.$or = sectionQueryOR;
            }
          }
        }
      }
    }

    if (subcategory) {
      // Try to resolve from Category model first
      const resolvedSub = await (async () => {
        if (mongoose.Types.ObjectId.isValid(subcategory as string)) {
          return await Category.findById(subcategory).select("_id parentId").lean();
        }
        // Use slug/name resolution
        const id = await resolveId(Category, subcategory as string, "Category");
        if (id) return await Category.findById(id).select("_id parentId").lean();
        return null;
      })();

      if (resolvedSub) {
        // If it's a ROOT category (no parent), it should be filtered via 'category' field
        if (!resolvedSub.parentId) {
          query.category = resolvedSub._id;
        } else {
          query.subcategory = resolvedSub._id;
        }
      } else {
        // Fallback to old SubCategory model
        const subcategoryId = await resolveId(
          SubCategory,
          subcategory as string,
          "SubCategory"
        );
        if (subcategoryId) query.subcategory = subcategoryId;
      }
    }

    if (brand) {
      query.brand = brand;
    }

    if (minPrice || maxPrice) {
      query.price = {};
      if (minPrice) query.price.$gte = Number(minPrice);
      if (maxPrice) query.price.$lte = Number(maxPrice);
    }

    if (minDiscount) {
      // The stored `discount` field is derived from compareAtPrice and is unreliable,
      // so match on the discount customers actually get: variation price vs discPrice,
      // falling back to top-level mrp vs price.
      const minDiscountValue = Number(minDiscount);
      const variationDiscount = {
        $max: {
          $map: {
            input: { $ifNull: ["$variations", []] },
            as: "v",
            in: {
              $cond: [
                {
                  $and: [
                    { $gt: ["$$v.discPrice", 0] },
                    { $gt: ["$$v.price", "$$v.discPrice"] },
                  ],
                },
                {
                  $multiply: [
                    {
                      $divide: [
                        { $subtract: ["$$v.price", "$$v.discPrice"] },
                        "$$v.price",
                      ],
                    },
                    100,
                  ],
                },
                0,
              ],
            },
          },
        },
      };
      const topLevelDiscount = {
        $cond: [
          {
            $and: [
              { $gt: [{ $ifNull: ["$mrp", 0] }, 0] },
              { $gt: ["$mrp", "$price"] },
            ],
          },
          {
            $multiply: [
              { $divide: [{ $subtract: ["$mrp", "$price"] }, "$mrp"] },
              100,
            ],
          },
          0,
        ],
      };

      query.$expr = {
        $gte: [
          {
            $max: [
              { $ifNull: [variationDiscount, 0] },
              topLevelDiscount,
            ],
          },
          minDiscountValue,
        ],
      };
    }

    if (search) {
      // Use text search for broad matching
      query.$text = { $search: search as string };
    }

    // Calculate skip for pagination
    const skip = (Number(page) - 1) * Number(limit);

    // Build sort object
    let sortOptions: any = { createdAt: -1 }; // Default new to old
    if (sort === "price_asc" || sort === "price_low") sortOptions = { price: 1 };
    if (sort === "price_desc" || sort === "price_high") sortOptions = { price: -1 };
    if (sort === "discount") sortOptions = { discount: -1 };
    if (sort === "popular" || sort === "relevance") sortOptions = { popular: -1, dealOfDay: -1 };
    if (sort === "rating") sortOptions = { rating: -1 };
    if (sort === "newest") sortOptions = { createdAt: -1 };

    const products = await Product.find(query)
      .populate("category", "name icon image")
      .populate("brand", "name")
      .populate("tax", "name percentage")
      .populate("seller", "storeName")
      .sort(sortOptions)
      .skip(skip)
      .limit(Number(limit))
      .lean();

    await populateProductsSubcategory(products);

    const total = await Product.countDocuments(query);

    const sellerIdFrom = (p: any) =>
      p.seller?._id?.toString() ?? p.seller?.toString() ?? "";

    return res.status(200).json({
      success: true,
      data: products.map((p: any) => {
        const fallbackImage = p.mainImage || p.variations?.find((v: any) => !!v.image)?.image || "";
        return {
          ...p,
          mainImage: fallbackImage,
          // If location was provided, check seller proximity. If not, mark all as available.
          isAvailable: (!userLat || !userLng)
            ? true
            : nearbySellerIds.some(
                (id) => id.toString() === sellerIdFrom(p)
              ),
        };
      }),
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total,
        pages: Math.ceil(total / Number(limit)),
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: "Error fetching products",
      error: error.message,
    });
  }
};

// Get single product by ID (public)
export const getProductById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { latitude, longitude } = req.query; // User location

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID",
      });
    }

    const approvedSellerIds = await getApprovedSellerIds();

    const product = await Product.findOne({
      _id: id,
      status: "Active",
      publish: true,
      seller: { $in: approvedSellerIds },
    })
      .populate("category", "name")
      .populate("brand", "name")
      .populate("tax", "name percentage")
      .populate(
        "seller",
        "storeName city fssaiLicNo address location serviceRadiusKm rating reviewsCount createdAt"
      )
      .lean();

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found or unavailable",
      });
    }

    preparePreviewImage(product);

    await populateProductsSubcategory(product);

    // Parse location
    const userLat = latitude ? parseFloat(latitude as string) : null;
    const userLng = longitude ? parseFloat(longitude as string) : null;
    const seller = product.seller as any;

    // Initialize availability flag
    let isAvailableAtLocation = false;

    // Safely get seller ID - handle both populated and unpopulated cases
    let sellerId: mongoose.Types.ObjectId | null = null;
    if (seller) {
      if (typeof seller === "object" && seller._id) {
        // Seller is populated
        sellerId = seller._id;
      } else if (seller instanceof mongoose.Types.ObjectId) {
        // Seller is an ObjectId (not populated)
        sellerId = seller;
      } else if (typeof seller === "string") {
        // Seller is a string ID
        sellerId = new mongoose.Types.ObjectId(seller);
      }
    }

    // Check location availability if coordinates are provided
    if (
      userLat &&
      userLng &&
      !isNaN(userLat) &&
      !isNaN(userLng) &&
      sellerId &&
      seller?.location
    ) {
      const nearbySellerIds = await findSellersWithinRange(userLat, userLng);
      isAvailableAtLocation = nearbySellerIds.some(
        (id) => id.toString() === sellerId!.toString()
      );
    }

    // Find similar products (by category)
    // Filter by location
    const similarProductsQuery: any = {
      _id: { $ne: product._id },
      status: "Active",
      publish: true,
      seller: { $in: approvedSellerIds },
      // Exclude shop-by-store-only products from similar products
      $or: [
        { isShopByStoreOnly: { $ne: true } },
        { isShopByStoreOnly: { $exists: false } },
      ],
    };

    // Safely get category ID - handle both populated and unpopulated cases
    let categoryId: mongoose.Types.ObjectId | null = null;
    if (product.category) {
      if (
        typeof product.category === "object" &&
        (product.category as any)._id
      ) {
        // Category is populated
        categoryId = (product.category as any)._id;
      } else if (product.category instanceof mongoose.Types.ObjectId) {
        // Category is an ObjectId (not populated)
        categoryId = product.category;
      } else if (typeof product.category === "string") {
        // Category is a string ID
        categoryId = new mongoose.Types.ObjectId(product.category);
      }
    }

    // Only add category filter if we have a valid category ID
    if (categoryId) {
      similarProductsQuery.category = categoryId;
    }

    // Filter similar products by location
    if (userLat && userLng && !isNaN(userLat) && !isNaN(userLng)) {
      const nearbySellerIds = await findSellersWithinRange(userLat, userLng);
      if (nearbySellerIds.length > 0) {
        similarProductsQuery.seller = { $in: nearbySellerIds };
      } else {
        // No sellers nearby, return empty similar products
        similarProductsQuery.seller = { $in: [] };
      }
    }

    const SUGGESTION_LIMIT = 12;
    const suggestionFields =
      "productName price mrp variations netQuantity mainImage pack discount _id rating reviewsCount";

    const similarProducts: any[] = await Product.find(similarProductsQuery)
      .limit(SUGGESTION_LIMIT)
      .select(suggestionFields);

    // Category has too few products: top up with other suggestions
    // (same location / visibility rules, any category)
    if (similarProducts.length < SUGGESTION_LIMIT && categoryId) {
      const { category: _omit, ...fallbackQuery } = similarProductsQuery;
      const excludeIds = [
        product._id,
        ...similarProducts.map((p: any) => p._id),
      ];
      const extra = await Product.find({
        ...fallbackQuery,
        _id: { $nin: excludeIds },
      })
        .limit(SUGGESTION_LIMIT - similarProducts.length)
        .select(suggestionFields);
      similarProducts.push(...extra);
    }

    const productObj = typeof product.toObject === "function" ? product.toObject() : product;
    if (!productObj.mainImage) {
      productObj.mainImage = productObj.variations?.find((v: any) => !!v.image)?.image || "";
    }

    const mappedSimilarProducts = similarProducts.map((p: any) => {
      const pObj = typeof p.toObject === "function" ? p.toObject() : p;
      return {
        ...pObj,
        mainImage: pObj.mainImage || pObj.variations?.find((v: any) => !!v.image)?.image || "",
      };
    });

    return res.status(200).json({
      success: true,
      data: {
        ...productObj,
        similarProducts: mappedSimilarProducts,
        isAvailableAtLocation, // Add availability flag to response
      },
    });
  } catch (error: any) {
    console.error("Error in getProductById:", {
      productId: req.params.id,
      error: error.message,
      stack: error.stack,
    });
    return res.status(500).json({
      success: false,
      message: "Error fetching product details",
      error: error.message,
    });
  }
};
