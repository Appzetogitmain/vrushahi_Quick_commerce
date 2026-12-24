import { Request, Response } from "express";
import Category from "../../../models/Category";
import SubCategory from "../../../models/SubCategory";
import Product from "../../../models/Product";
import mongoose from "mongoose";
import HeaderCategory from "../../../models/HeaderCategory";
import HomeSection from "../../../models/HomeSection";
import { cache } from "../../../utils/cache";
import { getApprovedSellerIds } from "../../../utils/locationHelper";

// Cached category lists depend on which sellers are approved, so they are
// stored with that set and ignored as soon as it changes.
type SellerScopedCache = { sellersKey: string; data: any };
const sellersKeyOf = (ids: mongoose.Types.ObjectId[]) =>
  ids.map((id) => id.toString()).sort().join(",");
const getSellerScoped = (cacheKey: string, sellersKey: string) => {
  const cached = cache.get<SellerScopedCache>(cacheKey);
  return cached && cached.sellersKey === sellersKey ? cached.data : null;
};

// Get all categories (public) - with caching
export const getCategories = async (_req: Request, res: Response) => {
  try {
    const cacheKey = "customer-categories-list";

    // Try cache first
    const approvedSellerIds = await getApprovedSellerIds();
    const sellersKey = sellersKeyOf(approvedSellerIds);
    let categories = getSellerScoped(cacheKey, sellersKey);

    if (!categories) {
      // Fetch all active root categories
      const activeCategories = await Category.find({
        status: "Active",
        parentId: null
      })
        .sort({ order: 1 })
        .select("name image icon description color slug _id")
        .lean();

      // Get count of products per category
      const activeProductMatch = { status: "Active", publish: true, seller: { $in: approvedSellerIds } };
      
      const categoryCounts = await Product.aggregate([
        { $match: activeProductMatch },
        { $group: { _id: "$category", count: { $sum: 1 } } },
      ]);

      const categoryCountMap = new Map<string, number>();
      categoryCounts.forEach((item) => {
        if (item._id) {
          categoryCountMap.set(item._id.toString(), item.count);
        }
      });

      // Filter categories to only those that have products (directly or via subcategories)
      // For now, we'll check direct category products for simplicity, 
      // but in a nested structure, we might need a more complex recursive check.
      // However, most root categories have their own 'category' ID in Products too.
      
      // Let's also check subcategories
      const subCategories = await SubCategory.find({}).lean();
      const subCategoryCountMap = new Map<string, number>();
      
      const subCounts = await Product.aggregate([
        { $match: activeProductMatch },
        { $group: { _id: "$subcategory", count: { $sum: 1 } } }
      ]);
      
      subCounts.forEach(item => {
        if (item._id) subCategoryCountMap.set(item._id.toString(), item.count);
      });

      const filteredCategories = await Promise.all(activeCategories.map(async (cat) => {
        const directCount = categoryCountMap.get(cat._id.toString()) || 0;
        
        // Find subs for this cat
        const catSubs = subCategories.filter(s => s.category.toString() === cat._id.toString());
        const subCount = catSubs.reduce((acc, sub) => acc + (subCategoryCountMap.get(sub._id.toString()) || 0), 0);
        
        const total = directCount + subCount;
        
        if (total > 0) return cat;
        return null;
      }));

      categories = filteredCategories.filter(Boolean);

      // Cache for 10 minutes
      cache.set(cacheKey, { sellersKey, data: categories }, 10 * 60 * 1000);
    }

    return res.status(200).json({
      success: true,
      data: categories,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: "Error fetching categories",
      error: error.message,
    });
  }
};

// Get all categories with their subcategories (for menu/sidebar) - with caching
export const getCategoriesWithSubs = async (_req: Request, res: Response) => {
  try {
    const cacheKey = "customer-categories-tree";

    // Try cache first
    const approvedSellerIds = await getApprovedSellerIds();
    const sellersKey = sellersKeyOf(approvedSellerIds);
    let categoriesWithSubs = getSellerScoped(cacheKey, sellersKey);

    if (categoriesWithSubs) {
      return res.status(200).json({
        success: true,
        data: categoriesWithSubs,
      });
    }

    const categories = await Category.find({ status: "Active" })
      .sort({ order: 1 })
      .lean();

    // Build product count maps to filter categories/subcategories that actually have products
    const activeProductMatch = { status: "Active", publish: true, seller: { $in: approvedSellerIds } };

    const [categoryCounts, subcategoryCounts] = await Promise.all([
      Product.aggregate([
        { $match: activeProductMatch },
        { $group: { _id: "$category", count: { $sum: 1 } } },
      ]),
      Product.aggregate([
        { $match: activeProductMatch },
        { $group: { _id: "$subcategory", count: { $sum: 1 } } },
      ]),
    ]);

    const categoryCountMap = new Map<string, number>();
    categoryCounts.forEach((item) => {
      if (item._id) {
        categoryCountMap.set(item._id.toString(), item.count);
      }
    });

    const subcategoryCountMap = new Map<string, number>();
    subcategoryCounts.forEach((item) => {
      if (item._id) {
        subcategoryCountMap.set(item._id.toString(), item.count);
      }
    });

    categoriesWithSubs = await Promise.all(
      categories.map(async (category) => {
        const subcategories = await SubCategory.find({
          category: category._id,
        })
          .sort({ order: 1 })
          .select("name image order");

        // Keep only subcategories that have at least one product
        const filteredSubs = subcategories.filter((sub) =>
          subcategoryCountMap.has(sub._id.toString())
        );

        const directCategoryCount =
          categoryCountMap.get(category._id.toString()) || 0;
        const subsProductCount = filteredSubs.reduce(
          (total, sub) =>
            total + (subcategoryCountMap.get(sub._id.toString()) || 0),
          0
        );
        const totalProducts = directCategoryCount + subsProductCount;

        // Exclude category if no products in category or its subcategories
        if (totalProducts === 0) {
          return null;
        }

        return {
          ...category,
          subcategories: filteredSubs,
          totalProducts,
        };
      })
    ).then((list) => list.filter(Boolean));

    // Cache for 10 minutes
    cache.set(cacheKey, { sellersKey, data: categoriesWithSubs }, 10 * 60 * 1000);

    return res.status(200).json({
      success: true,
      data: categoriesWithSubs,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: "Error fetching categories tree",
      error: error.message,
    });
  }
};

// Get single category details with subcategories - with caching
export const getCategoryById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const cacheKey = `customer-category-${id}`;

    // Try cache first
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.status(200).json({
        success: true,
        data: cached,
      });
    }

    console.log(`[getCategoryById] Looking for category with id/slug: ${id}`);
    let category;

    // Try to find by ObjectId first (only active categories for public endpoint)
    if (mongoose.Types.ObjectId.isValid(id)) {
      category = await Category.findOne({
        _id: id,
        status: "Active",
      }).lean();
    }

    // If not found by ID, try by slug (case-insensitive, only active categories)
    if (!category) {
      // Try exact slug match first
      category = await Category.findOne({
        slug: id,
        status: "Active",
      }).lean();

      // Try case-insensitive slug match
      if (!category) {
        category = await Category.findOne({
          slug: { $regex: new RegExp(`^${id}$`, "i") },
          status: "Active",
        }).lean();
      }

      // Try name match as fallback (case-insensitive)
      if (!category) {
        // First try standard replacement
        let namePattern = id.replace(/[-_]/g, " ");
        category = await Category.findOne({
          name: { $regex: new RegExp(`^${namePattern}$`, "i") },
          status: "Active",
        }).lean();

        // If not found, try replacing " and " with " & " specifically for categories like "Vegetables & Fruits"
        if (!category && id.includes("and")) {
          const withAmpersand = id.replace(/-and-/g, " & ").replace(/-/g, " ");
          category = await Category.findOne({
            name: { $regex: new RegExp(`^${withAmpersand}$`, "i") },
            status: "Active",
          }).lean();
        }
      }
    }

    if (!category) {
      // Check if it's a subcategory
      if (mongoose.Types.ObjectId.isValid(id)) {
        const subcategory = await SubCategory.findById(id).lean();
        if (subcategory) {
          // Find the parent category
          category = await Category.findById(subcategory.category).lean();
          if (category) {
            // Return both for the frontend to decide
            const subcategories = await SubCategory.find({
              category: category._id,
            })
              .select("name image order category")
              .sort({
                order: 1,
              });
            return res.status(200).json({
              success: true,
              data: {
                category,
                subcategories,
                currentSubcategory: subcategory,
              },
            });
          }
        }
      }

      // Try to find if it's a HeaderCategory slug
      const hb = await HeaderCategory.findOne({
        slug: { $regex: new RegExp(`^${id}$`, "i") },
        status: "Published"
      }).lean();

      if (hb) {
        console.log(`[getCategoryById] Found HeaderCategory: ${hb.name}`);
        // Find categories under this header
        const categories = await Category.find({
          headerCategoryId: hb._id,
          status: "Active"
        })
          .select("name image icon description color slug _id parentId")
          .sort({ order: 1 })
          .lean();

        // Organize them: root categories as subcategories
        const rootCategories = categories.filter(c => !c.parentId);

        return res.status(200).json({
          success: true,
          data: {
            category: {
              ...hb,
              _id: hb._id,
              name: hb.name,
              icon: hb.iconName,
              isHeader: true
            },
            subcategories: rootCategories,
            currentSubcategory: null
          }
        });
      }

      // Try to find if it's a HomeSection slug
      const section = await HomeSection.findOne({
        slug: { $regex: new RegExp(`^${id}$`, "i") },
        isActive: true
      }).lean();

      if (section) {
        console.log(`[getCategoryById] Found HomeSection: ${section.title}`);
        
        // Fetch categories that belong to this section to show as "subcategories" in the sidebar
        const sectionCategories = section.categories && section.categories.length > 0
          ? await Category.find({ _id: { $in: section.categories }, status: "Active" })
            .select("name image icon slug _id")
            .lean()
          : [];

        return res.status(200).json({
          success: true,
          data: {
            category: {
              _id: section._id,
              name: section.title,
              icon: "🏷️",
              isCollection: true,
              slug: section.slug,
              backgroundImage: section.backgroundImage,
              backgroundColor: section.backgroundColor,
              titleColor: section.titleColor
            },
            subcategories: [
              {
                _id: "all",
                id: "all",
                name: "All",
                icon: "📦",
                isActive: true,
              },
              ...sectionCategories.map(c => ({
                ...c,
                id: c.slug || c._id.toString()
              }))
            ],
            currentSubcategory: null
          }
        });
      }

      console.log(`[getCategoryById] Category/Section not found: ${id}`);
      return res.status(404).json({
        success: false,
        message: `Category not found: ${id}`,
      });
    }

    console.log(
      `[getCategoryById] Found category: ${category.name} (${category._id})`
    );

    // Ensure category._id is treated as ObjectId for the query
    let catId = category._id;
    if (typeof catId === 'string') {
      try {
        catId = new mongoose.Types.ObjectId(catId);
      } catch (e) {
        console.error("Failed to cast category ID to ObjectId:", e);
      }
    }

    // Query for BOTH ObjectId and String representation to be safe against legacy data references
    // Use Category model to find subcategories (children) instead of separate SubCategory model
    // Using parentId to find children
    const subcategories = await Category.find({
      parentId: { $in: [catId, catId.toString()] },
      status: "Active"
    })
      .select("name image order slug icon")
      .sort({
        order: 1,
      });

    console.log(`[getCategoryById] Found ${subcategories.length} subcategories for ${category.name}`);

    const responseData = {
      category,
      subcategories,
      currentSubcategory: null,
    };

    // Cache for 10 minutes
    cache.set(cacheKey, responseData, 10 * 60 * 1000);

    return res.status(200).json({
      success: true,
      data: responseData,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: "Error fetching category details",
      error: error.message,
    });
  }
};
