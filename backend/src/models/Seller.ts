import mongoose, { Document, Schema } from 'mongoose';
import bcrypt from 'bcrypt';
import { isValidAadhaarNumber } from '../utils/aadhaar';

export interface ISeller extends Document {
  // Authentication
  sellerName: string;
  password: string;
  email: string;
  mobile: string;

  // Store Info
  storeName: string;
  panCard?: string;
  category: string;
  taxName?: string;
  address: string;
  taxNumber?: string;
  tanNumber?: string;
  storeDescription?: string;
  storeBanner?: string;
  fssaiLicNo?: string;
  fssaiLicense?: string; // Uploaded FSSAI license document (image/PDF URL)
  gstNumber?: string;
  workingHours?: {
    open: string;
    close: string;
    workingDays: string[];
    offDays?: string[];
  };
  socialLinks?: {
    facebook?: string;
    instagram?: string;
    twitter?: string;
  };

  // Store Location Info
  city: string;
  serviceableArea?: string;
  searchLocation?: string;
  pincode?: string;
  latitude?: string;
  longitude?: string;
  // GeoJSON location for geospatial queries
  location?: {
    type: 'Point';
    coordinates: [number, number]; // [longitude, latitude]
  };
  // Service radius in kilometers
  serviceRadiusKm?: number;

  // Payment Details
  accountName?: string;
  bankName?: string;
  branch?: string;
  accountNumber?: string;
  ifsc?: string;
  upiId?: string;

  // Documents (URLs pointing to cloud storage)
  profile?: string;
  storeImage?: string;
  idProof?: string; // Legacy combined Aadhaar/PAN upload (sellers registered before the split)
  addressProof?: string;
  businessLicense?: string;
  aadharNumber?: string; // 12-digit Aadhaar number; select: false, load with "+aadharNumber"
  aadharDocument?: string; // Aadhaar card, front side
  aadharDocumentBack?: string; // Aadhaar card, back side
  panDocument?: string;
  gstDocument?: string;

  // Settings
  requireProductApproval: boolean;
  viewCustomerDetails: boolean;
  commission: number;
  commissionRate?: number; // Alias or specific rate

  // Subscription Business Model Fields
  businessModel: 'Commission' | 'Subscription';
  subscriptionStatus: 'None' | 'Pending' | 'Active' | 'Expired';
  selectedPlanId?: mongoose.Types.ObjectId;
  currentSubscriptionId?: mongoose.Types.ObjectId;

  // Status
  status: 'Approved' | 'Pending' | 'Rejected' | 'Deleted' | 'Blocked' | 'Payment Pending';
  balance: number;
  lockedBalance: number;
  lifetimeEarnings: number;
  categories: (string | mongoose.Types.ObjectId)[];
  logo?: string;
  isShopOpen: boolean;
  rating: number;
  reviewsCount: number;
  rejectionReason?: string;
  // Set when an approved seller changes verification documents; cleared when
  // an admin approves or rejects the seller again.
  documentReview?: {
    changedFields: string[];
    requestedAt: Date;
  };
  fcmTokens?: string[];
  fcmTokenMobile?: string[];
  deletedAt?: Date;
  blockReason?: string;
  statusBeforeBlock?: string; // Restored when the seller is unblocked

  createdAt: Date;
  updatedAt: Date;
  comparePassword(candidatePassword: string): Promise<boolean>;
}

const SellerSchema = new Schema<ISeller>(
  {
    // Authentication
    sellerName: {
      type: String,
      required: [true, 'Seller name is required'],
      trim: true,
    },
    password: {
      type: String,
      required: false, // Password not required during signup
      minlength: [6, 'Password must be at least 6 characters'],
      select: false, // Don't return password by default
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      validate: {
        validator: function (v: string) {
          return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
        },
        message: 'Please enter a valid email address',
      },
    },
    mobile: {
      type: String,
      required: [true, 'Mobile number is required'],
      unique: true,
      trim: true,
      validate: {
        validator: function (v: string) {
          return /^[0-9]{10}$/.test(v);
        },
        message: 'Mobile number must be 10 digits',
      },
    },

    // Store Info
    storeName: {
      type: String,
      required: [true, 'Store name is required'],
      trim: true,
    },
    panCard: {
      type: String,
      trim: true,
    },
    category: {
      type: String,
      required: [true, 'Category is required'],
      trim: true,
    },
    taxName: {
      type: String,
      trim: true,
    },
    address: {
      type: String,
      required: false,
      trim: true,
    },
    taxNumber: {
      type: String,
      trim: true,
    },
    tanNumber: {
      type: String,
      trim: true,
    },
    storeDescription: {
      type: String,
      trim: true,
    },
    storeBanner: {
      type: String,
      trim: true,
    },
    fssaiLicNo: {
      type: String,
      trim: true,
    },
    fssaiLicense: {
      type: String,
      trim: true,
    },
    gstNumber: {
      type: String,
      trim: true,
      uppercase: true,
      validate: {
        validator: function (v: string) {
          if (!v) return true;
          return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(v);
        },
        message: 'Invalid GST Number format',
      },
    },
    workingHours: {
      open: { type: String },
      close: { type: String },
      workingDays: [{ type: String }],
      offDays: [{ type: String }],
    },
    socialLinks: {
      facebook: { type: String },
      instagram: { type: String },
      twitter: { type: String },
    },

    // Store Location Info
    city: {
      type: String,
      required: false,
      trim: true,
    },
    serviceableArea: {
      type: String,
      trim: true,
    },
    searchLocation: {
      type: String,
      trim: true,
    },
    pincode: {
      type: String,
      trim: true,
    },
    latitude: {
      type: String,
      trim: true,
    },
    longitude: {
      type: String,
      trim: true,
    },
    // GeoJSON location for geospatial queries
    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point',
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
      },
    },
    // Service radius in kilometers (default: 10km if not specified)
    serviceRadiusKm: {
      type: Number,
      default: 10,
      min: [0.1, 'Service radius must be at least 0.1 km'],
      max: [100, 'Service radius cannot exceed 100 km'],
    },

    // Payment Details
    accountName: {
      type: String,
      trim: true,
    },
    bankName: {
      type: String,
      trim: true,
    },
    branch: {
      type: String,
      trim: true,
    },
    accountNumber: {
      type: String,
      trim: true,
    },
    ifsc: {
      type: String,
      trim: true,
    },
    upiId: {
      type: String,
      trim: true,
    },

    // Documents (URLs)
    profile: {
      type: String,
      trim: true,
    },
    storeImage: {
      type: String,
      trim: true,
    },
    idProof: {
      type: String,
      trim: true,
    },
    addressProof: {
      type: String,
      trim: true,
    },
    businessLicense: {
      type: String,
      trim: true,
    },
    aadharNumber: {
      type: String,
      trim: true,
      // Not returned unless asked for, so populated sellers (orders, carts…)
      // never expose it. Seller profile and admin queries select "+aadharNumber".
      select: false,
      set: (v: string) => (v ? String(v).replace(/[\s-]/g, '') : v),
      validate: {
        validator: (v: string) => !v || isValidAadhaarNumber(v),
        message: 'Invalid Aadhaar number',
      },
    },
    aadharDocument: {
      type: String,
      trim: true,
    },
    aadharDocumentBack: {
      type: String,
      trim: true,
    },
    panDocument: {
      type: String,
      trim: true,
    },
    gstDocument: {
      type: String,
      trim: true,
    },

    // Settings
    requireProductApproval: {
      type: Boolean,
      default: false,
    },
    viewCustomerDetails: {
      type: Boolean,
      default: false,
    },
    commission: {
      type: Number,
      min: [0, 'Commission cannot be negative'],
    },

    // Subscription Business Model Fields
    businessModel: {
      type: String,
      enum: ['Commission', 'Subscription'],
      default: 'Commission'
    },
    subscriptionStatus: {
      type: String,
      enum: ['None', 'Pending', 'Active', 'Expired'],
      default: 'None'
    },
    selectedPlanId: {
      type: Schema.Types.ObjectId,
      ref: 'SubscriptionPlan'
    },
    currentSubscriptionId: {
      type: Schema.Types.ObjectId,
      ref: 'SellerSubscription'
    },

    // Status
    status: {
      type: String,
      enum: ['Approved', 'Pending', 'Rejected', 'Deleted', 'Blocked', 'Payment Pending'],
      default: 'Pending',
    },
    rejectionReason: {
      type: String,
      trim: true,
    },
    documentReview: {
      changedFields: { type: [String], default: undefined },
      requestedAt: { type: Date },
    },
    blockReason: {
      type: String,
      trim: true,
    },
    statusBeforeBlock: {
      type: String,
      enum: ['Approved', 'Pending', 'Rejected', 'Payment Pending'],
    },
    balance: {
      type: Number,
      default: 0,
    },
    lockedBalance: {
      type: Number,
      default: 0,
      min: [0, 'Locked balance cannot be negative'],
    },
    lifetimeEarnings: {
      type: Number,
      default: 0,
      min: [0, 'Lifetime earnings cannot be negative'],
    },
    categories: {
      type: [String],
      default: [],
    },
    logo: {
      type: String,
      trim: true,
    },
    isShopOpen: {
      type: Boolean,
      default: true,
    },
    rating: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
    },
    reviewsCount: {
      type: Number,
      default: 0,
    },
    fcmTokens: {
      type: [String],
      default: [],
    },
    fcmTokenMobile: {
      type: [String],
      default: [],
    },
    deletedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

// Hash password before saving (only if password is provided)
SellerSchema.pre('save', async function (this: ISeller, next) {
  // Skip password hashing if password is not provided or not modified
  if (!this.isModified('password') || !this.password) {
    return next();
  }

  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error: any) {
    next(error);
  }
});

// Method to compare password
SellerSchema.methods.comparePassword = async function (
  candidatePassword: string
): Promise<boolean> {
  return bcrypt.compare(candidatePassword, this.password);
};

// Create geospatial index on location field for efficient queries
SellerSchema.index({ location: '2dsphere' });
SellerSchema.index({ status: 1 }); // Compound index for status + location queries

const Seller = mongoose.model<ISeller>('Seller', SellerSchema);

export default Seller;

