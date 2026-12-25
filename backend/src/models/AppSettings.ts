import mongoose, { Document, Schema } from "mongoose";

export interface IAppSettings extends Document {
  // App Info
  appName: string;
  appLogo?: string;
  appFavicon?: string;
  estimatedDeliveryTime?: string;

  // Contact Info
  contactEmail: string;
  contactPhone: string;
  supportEmail?: string;
  supportPhone?: string;

  // Address
  companyAddress?: string;
  companyCity?: string;
  companyState?: string;
  companyPincode?: string;
  companyCountry?: string;

  // Payment Settings
  paymentMethods: {
    cod: boolean;
    online: boolean;
    wallet: boolean;
    upi: boolean;
  };
  minimumWithdrawalAmount?: number;
  paymentGateways?: {
    razorpay?: {
      enabled: boolean;
      keyId?: string;
      keySecret?: string;
    };
    stripe?: {
      enabled: boolean;
      publishableKey?: string;
      secretKey?: string;
    };
  };

  // SMS Gateway Settings
  smsGateway?: {
    provider: string; // e.g., 'Twilio', 'MSG91', 'TextLocal'
    apiKey?: string;
    apiSecret?: string;
    senderId?: string;
    enabled: boolean;
  };

  // Commission Settings
  defaultCommission?: number;

  // Delivery Settings
  platformFee?: number;
  deliveryCharges: number;
  freeDeliveryThreshold?: number;
  riderCashLimit?: number;
  riderPoliceVerificationDays?: number;
  riderMaxConcurrentOrders?: number;
  maxSellerRadiusKm: number;
  riderPriorityRadiusKm: number;
  riderMaxRadiusKm: number;
  riderAcceptMinutes: number;
  returnPickupFee?: number;

  deliveryConfig?: {
    isDistanceBased: boolean;
    googleMapsKey?: string;
    baseCharge: number;
    baseDistance: number;
    kmRate: number;
    deliveryBoyKmRate?: number;
    deliveryBoyBasePay?: number;
  };

  // Tax Settings
  gstEnabled: boolean;
  gstRate?: number;
  /** The admin's GST number, shown on invoices for sellers without their own */
  companyGstin?: string;

  // Policies
  privacyPolicy?: string;
  termsOfService?: string;
  returnPolicy?: string;
  refundPolicy?: string;
  customerAppPolicy?: string;
  deliveryAppPolicy?: string;

  // FAQ
  faq?: Array<{
    question: string;
    answer: string;
  }>;

  // Home Sections Configuration
  homeSections?: Array<{
    title: string;
    category?: mongoose.Types.ObjectId;
    subcategory?: mongoose.Types.ObjectId;
    city?: string;
    deliverableArea?: string;
    status: string;
    productSortBy?: string;
    productLimit?: number;
    order: number;
  }>;

  // Feature Flags
  features: {
    sellerRegistration: boolean;
    productApproval: boolean;
    orderTracking: boolean;
    wallet: boolean;
    coupons: boolean;
  };

  // Maintenance Mode
  maintenanceMode: boolean;
  maintenanceMessage?: string;

  // "Lowest Prices Ever" home section
  lowestPricesSection: {
    enabled: boolean;      // Hide the whole section on the storefront when false
    autoFill: boolean;     // Auto-show top-discounted products when admin picked none
    autoFillLimit: number; // How many products the auto-fill should show
  };

  // Updated By
  updatedBy?: mongoose.Types.ObjectId;

  createdAt: Date;
  updatedAt: Date;
}

// Extension for static methods
export interface IAppSettingsModel extends mongoose.Model<IAppSettings> {
  getSettings(): Promise<IAppSettings>;
}

const AppSettingsSchema = new Schema<IAppSettings>(
  {
    // App Info
    appName: {
      type: String,
      required: [true, "App name is required"],
      default: "vrushahi",
      trim: true,
    },
    appLogo: {
      type: String,
      trim: true,
    },
    appFavicon: {
      type: String,
      trim: true,
    },
    estimatedDeliveryTime: {
      type: String,
      default: "24 minutes",
      trim: true,
    },

    // Contact Info
    contactEmail: {
      type: String,
      required: [true, "Contact email is required"],
      trim: true,
    },
    contactPhone: {
      type: String,
      required: [true, "Contact phone is required"],
      trim: true,
    },
    supportEmail: {
      type: String,
      trim: true,
    },
    supportPhone: {
      type: String,
      trim: true,
    },

    // Address
    companyAddress: {
      type: String,
      trim: true,
    },
    companyCity: {
      type: String,
      trim: true,
    },
    companyState: {
      type: String,
      trim: true,
    },
    companyPincode: {
      type: String,
      trim: true,
    },
    companyCountry: {
      type: String,
      default: "India",
      trim: true,
    },

    // Payment Settings
    paymentMethods: {
      cod: {
        type: Boolean,
        default: true,
      },
      online: {
        type: Boolean,
        default: true,
      },
      wallet: {
        type: Boolean,
        default: true,
      },
      upi: {
        type: Boolean,
        default: true,
      },
    },
    minimumWithdrawalAmount: {
      type: Number,
      default: 100,
      min: [0, "Minimum withdrawal amount cannot be negative"],
    },
    paymentGateways: {
      razorpay: {
        enabled: { type: Boolean, default: false },
        keyId: String,
        keySecret: String,
      },
      stripe: {
        enabled: { type: Boolean, default: false },
        publishableKey: String,
        secretKey: String,
      },
    },

    // SMS Gateway Settings
    smsGateway: {
      provider: {
        type: String,
        trim: true,
      },
      apiKey: {
        type: String,
        trim: true,
      },
      apiSecret: {
        type: String,
        trim: true,
      },
      senderId: {
        type: String,
        trim: true,
      },
      enabled: {
        type: Boolean,
        default: false,
      },
    },

    // Commission Settings
    defaultCommission: {
      type: Number,
      default: 10,
      min: [0, "Commission cannot be negative"],
      max: [100, "Commission cannot exceed 100%"],
    },

    // Delivery Settings
    platformFee: {
      type: Number,
      default: 2,
      min: [0, "Platform fee cannot be negative"],
    },
    deliveryCharges: {
      type: Number,
      default: 0,
      min: [0, "Delivery charges cannot be negative"],
    },
    freeDeliveryThreshold: {
      type: Number,
      min: [0, "Free delivery threshold cannot be negative"],
    },
    riderCashLimit: {
      type: Number,
      default: 500,
      min: [0, "Rider cash limit cannot be negative"],
    },
    riderPoliceVerificationDays: {
      type: Number,
      default: 30,
      min: [1, "Police verification days must be at least 1"],
    },
    riderMaxConcurrentOrders: {
      type: Number,
      default: 1,
      min: [1, "Max concurrent orders must be at least 1"],
    },
    // Furthest any seller may deliver
    maxSellerRadiusKm: {
      type: Number,
      default: 50,
      min: [0.1, "Maximum seller radius must be at least 0.1 km"],
      max: [100, "Maximum seller radius cannot exceed 100 km"],
    },
    // Riders within this distance of the store are offered an order first...
    riderPriorityRadiusKm: {
      type: Number,
      default: 7,
      min: [0.1, "Priority radius must be at least 0.1 km"],
    },
    // ...then riders up to this distance. Nobody further away is offered it
    riderMaxRadiusKm: {
      type: Number,
      default: 25,
      min: [0.1, "Maximum search radius must be at least 0.1 km"],
      max: [100, "Maximum search radius cannot exceed 100 km"],
    },
    // Time riders get to accept in each search step
    riderAcceptMinutes: {
      type: Number,
      default: 2,
      min: [0.5, "Rider accept time must be at least 0.5 minutes"],
      max: [30, "Rider accept time cannot exceed 30 minutes"],
    },
    returnPickupFee: {
      type: Number,
      default: 20,
      min: [0, "Return pickup fee cannot be negative"],
    },

    deliveryConfig: {
      isDistanceBased: { type: Boolean, default: false },
      googleMapsKey: { type: String, trim: true },
      baseCharge: { type: Number, default: 0 },
      baseDistance: { type: Number, default: 0 },
      kmRate: { type: Number, default: 0 },
      deliveryBoyKmRate: { type: Number, default: 0 },
      deliveryBoyBasePay: { type: Number, default: 0 },
    },

    // Tax Settings
    gstEnabled: {
      type: Boolean,
      default: false,
    },
    gstRate: {
      type: Number,
      min: [0, "GST rate cannot be negative"],
      max: [100, "GST rate cannot exceed 100%"],
    },
    companyGstin: {
      type: String,
      trim: true,
    },

    // Policies
    privacyPolicy: {
      type: String,
      trim: true,
    },
    termsOfService: {
      type: String,
      trim: true,
    },
    returnPolicy: {
      type: String,
      trim: true,
    },
    refundPolicy: {
      type: String,
      trim: true,
    },
    customerAppPolicy: {
      type: String,
      trim: true,
    },
    deliveryAppPolicy: {
      type: String,
      trim: true,
    },

    // FAQ
    faq: [
      {
        question: {
          type: String,
          required: true,
          trim: true,
        },
        answer: {
          type: String,
          required: true,
          trim: true,
        },
      },
    ],

    // Home Sections Configuration
    homeSections: [
      {
        title: String,
        category: {
          type: Schema.Types.ObjectId,
          ref: "Category",
        },
        subcategory: {
          type: Schema.Types.ObjectId,
          ref: "SubCategory",
        },
        city: String,
        deliverableArea: String,
        status: String,
        productSortBy: String,
        productLimit: Number,
        order: {
          type: Number,
          default: 0,
        },
      },
    ],

    // Feature Flags
    features: {
      sellerRegistration: {
        type: Boolean,
        default: true,
      },
      productApproval: {
        type: Boolean,
        default: true,
      },
      orderTracking: {
        type: Boolean,
        default: true,
      },
      wallet: {
        type: Boolean,
        default: true,
      },
      coupons: {
        type: Boolean,
        default: true,
      },
    },

    // Maintenance Mode
    maintenanceMode: {
      type: Boolean,
      default: false,
    },
    maintenanceMessage: {
      type: String,
      trim: true,
    },

    // "Lowest Prices Ever" home section
    lowestPricesSection: {
      enabled: { type: Boolean, default: true },
      autoFill: { type: Boolean, default: true },
      autoFillLimit: { type: Number, default: 10, min: 1, max: 50 },
    },

    // Updated By
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: "Admin",
    },
  },
  {
    timestamps: true,
  }
);

// Ensure only one settings document exists
AppSettingsSchema.statics.getSettings = async function (this: mongoose.Model<IAppSettings>) {
  let settings = await this.findOne();
  if (!settings) {
    settings = await this.create({
      appName: "vrushahi",
      contactEmail: "contact@vrushahi.com",
      contactPhone: "1234567890",
      estimatedDeliveryTime: "24 minutes",
    });
  }
  return settings;
};

// Indexes
AppSettingsSchema.index({ appName: 1 });

const AppSettings = mongoose.model<IAppSettings, IAppSettingsModel>(
  "AppSettings",
  AppSettingsSchema
);

export default AppSettings;
