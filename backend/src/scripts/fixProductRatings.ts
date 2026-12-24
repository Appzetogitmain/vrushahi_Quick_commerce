/**
 * Recalculate every product's rating and review count from its real customer
 * reviews. Products without reviews go back to 0, which removes made-up ratings.
 *
 * Preview only:  npm run fix:product-ratings
 * Save changes:  npm run fix:product-ratings -- --apply
 */
import dotenv from "dotenv";
import mongoose from "mongoose";
import Product from "../models/Product";
import Review from "../models/Review";

dotenv.config();

const apply = process.argv.includes("--apply");

async function fixProductRatings() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not set");
  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected to database "${mongoose.connection.name}"`);

  // Same rule as Review.calculateAverageRating
  const stats = await Review.aggregate([
    { $match: { product: { $ne: null }, status: { $ne: "Rejected" } } },
    { $group: { _id: "$product", count: { $sum: 1 }, average: { $avg: "$rating" } } },
  ]);
  const real = new Map(
    stats.map((s) => [
      String(s._id),
      { rating: Math.round(s.average * 10) / 10, reviewsCount: s.count as number },
    ]),
  );

  const products = await Product.find().select("productName rating reviewsCount").lean();
  const updates = [];
  for (const product of products) {
    const correct = real.get(String(product._id)) || { rating: 0, reviewsCount: 0 };
    const rating = product.rating || 0;
    const reviewsCount = product.reviewsCount || 0;
    if (rating === correct.rating && reviewsCount === correct.reviewsCount) continue;

    console.log(
      `${product.productName}: ${rating} (${reviewsCount}) -> ${correct.rating} (${correct.reviewsCount})`,
    );
    updates.push({ updateOne: { filter: { _id: product._id }, update: { $set: correct } } });
  }

  console.log(`\n${updates.length} of ${products.length} products have a wrong rating.`);
  if (updates.length > 0 && apply) {
    const result = await Product.bulkWrite(updates);
    console.log(`Fixed ${result.modifiedCount} products.`);
  } else if (updates.length > 0) {
    console.log("Nothing was saved. Run again with -- --apply to save these changes.");
  }
}

fixProductRatings()
  .catch((error) => {
    console.error("Failed to fix product ratings:", error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
