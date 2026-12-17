"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DetailController = void 0;
const common_1 = require("@nestjs/common");
const public_decorator_1 = require("../auth/public.decorator");
const equity_ownership_service_1 = require("./equity-ownership.service");
const hk_pledges_1 = require("./hk-pledges");
const detail_service_1 = require("./detail.service");
let DetailController = class DetailController {
    constructor(detailService, ownership) {
        this.detailService = detailService;
        this.ownership = ownership;
    }
    getOwnership(symbol, date) {
        if (date !== undefined &&
            (typeof date !== 'string' ||
                !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
                !Number.isFinite(Date.parse(date)) ||
                new Date(date).toISOString().slice(0, 10) !== date)) {
            throw new common_1.BadRequestException('date must be YYYY-MM-DD');
        }
        return this.ownership.get(symbol, date);
    }
    getHongKongPledges(symbol, page = '1') {
        const code = /^HK(\d{4,5})$/i.exec(symbol)?.[1];
        if (!code)
            throw new common_1.BadRequestException('Hong Kong stock code required');
        if (typeof page !== 'string' || !/^[1-9]\d{0,4}$/.test(page)) {
            throw new common_1.BadRequestException('page must be a positive integer');
        }
        return (0, hk_pledges_1.loadHongKongPledges)(code.padStart(5, '0'), Number(page));
    }
    getChart(symbol, interval, range) {
        const validIntervals = ['1m', '5m', '15m', '1d', '1wk', '1mo', '3mo', '1y'];
        const iv = validIntervals.includes(interval)
            ? interval
            : '1m';
        return this.detailService.getChart(symbol, iv, range || '1d');
    }
    getDetail(symbol) {
        return this.detailService.getDetail(symbol);
    }
    getFinancials(symbol) {
        return this.detailService.getFinancials(symbol);
    }
};
exports.DetailController = DetailController;
__decorate([
    (0, common_1.Get)(':symbol/ownership'),
    __param(0, (0, common_1.Param)('symbol')),
    __param(1, (0, common_1.Query)('date')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", void 0)
], DetailController.prototype, "getOwnership", null);
__decorate([
    (0, common_1.Get)(':symbol/ownership/pledges'),
    __param(0, (0, common_1.Param)('symbol')),
    __param(1, (0, common_1.Query)('page')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], DetailController.prototype, "getHongKongPledges", null);
__decorate([
    (0, common_1.Get)(':symbol/chart'),
    __param(0, (0, common_1.Param)('symbol')),
    __param(1, (0, common_1.Query)('interval')),
    __param(2, (0, common_1.Query)('range')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String]),
    __metadata("design:returntype", void 0)
], DetailController.prototype, "getChart", null);
__decorate([
    (0, common_1.Get)(':symbol/detail'),
    __param(0, (0, common_1.Param)('symbol')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], DetailController.prototype, "getDetail", null);
__decorate([
    (0, common_1.Get)(':symbol/financials'),
    __param(0, (0, common_1.Param)('symbol')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], DetailController.prototype, "getFinancials", null);
exports.DetailController = DetailController = __decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Controller)('stock'),
    __metadata("design:paramtypes", [detail_service_1.DetailService,
        equity_ownership_service_1.EquityOwnershipService])
], DetailController);
//# sourceMappingURL=detail.controller.js.map