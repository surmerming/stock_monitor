import { AkShareService } from '../akshare/akshare.service';
import { StockService } from '../stock/stock.service';
import { FinancialStatementsService } from './financial-statements.service';
export declare class DetailService {
    private readonly stockService;
    private readonly akShareService;
    private readonly financialStatements;
    private readonly logger;
    constructor(stockService: StockService, akShareService: AkShareService, financialStatements: FinancialStatementsService);
    getChart(rawSymbol: string, interval?: '1m' | '5m' | '15m' | '1d' | '1wk' | '1mo' | '3mo' | '1y', _range?: string): Promise<{
        meta: {
            symbol: string;
            currency: string;
            exchangeName: string;
            longName: string;
            shortName: string;
            regularMarketPrice: number;
            chartPreviousClose: number;
            regularMarketDayHigh: number;
            regularMarketDayLow: number;
            regularMarketVolume: number;
            fiftyTwoWeekHigh: any;
            fiftyTwoWeekLow: any;
            timezone: string;
        };
        quotes: {
            date: string;
            open: number;
            high: number;
            low: number;
            close: number;
            volume: number;
            turnover?: number | null;
        }[];
    }>;
    private aggregateToYearly;
    getDetail(rawSymbol: string): Promise<{
        price: {
            symbol: string;
            shortName: string;
            longName: string;
            currency: string;
            exchange: string;
            marketState: any;
            regularMarketPrice: number;
            regularMarketChange: number;
            regularMarketChangePercent: number;
            regularMarketDayHigh: number;
            regularMarketDayLow: number;
            regularMarketVolume: number;
            regularMarketOpen: number;
            regularMarketPreviousClose: number;
            marketCap: number;
        };
        summaryDetail: {
            trailingPE: number;
            forwardPE: any;
            priceToBook: number;
            dividendYield: number;
            dividendRate: any;
            beta: any;
            fiftyTwoWeekHigh: number;
            fiftyTwoWeekLow: number;
            fiftyDayAverage: number;
            twoHundredDayAverage: number;
            averageVolume: any;
            averageVolume10days: any;
            marketCap: number;
        };
        financialData: {
            targetHighPrice: any;
            targetLowPrice: any;
            targetMeanPrice: any;
            targetMedianPrice: any;
            recommendationKey: any;
            recommendationMean: any;
            numberOfAnalystOpinions: any;
            totalRevenue: number;
            revenueGrowth: number;
            grossMargins: number;
            operatingMargins: number;
            profitMargins: number;
            returnOnEquity: number;
            debtToEquity: any;
            earningsGrowth: number;
            roeAvg: number;
            roeDiluted: number;
            roeNet: number;
            roa: number;
            roic: number;
            ebitMargin: number;
            currentRatio: number;
            quickRatio: number;
            debtRatio: number;
            equityMultiplier: number;
            cashRatio: number;
            arTurn: number;
            arDays: number;
            invTurn: number;
            invDays: number;
            taTurn: number;
            ocfToProfit: number;
            costExpenseRatio: number;
            basicEPS: number;
            dilutedEPS: number;
            bps: number;
            ocfps: number;
            fcps: number;
            udpps: number;
            cappps: number;
            surppps: number;
            revenue: number;
            cost: number;
            netProfit: number;
            netProfitParent: number;
            netProfitDeducted: number;
            equity: number;
            totalAssets: number;
            totalLiabilities: number;
            ocf: number;
        };
        moneyflow: {
            date: string;
            netFlow: number;
            superNet: number;
            largeNet: number;
            mediumNet: number;
            smallNet: number;
        };
        shortInterest: any;
        majorHolders: any;
        recommendationTrend: any[];
        insights: any;
        news: any[];
    }>;
    getFinancials(rawSymbol: string): Promise<{
        annual: {
            income: import("./financial-statements.service").FinancialRow[];
            balance: import("./financial-statements.service").FinancialRow[];
            cashflow: import("./financial-statements.service").FinancialRow[];
        };
        quarterly: {
            income: import("./financial-statements.service").FinancialRow[];
            balance: import("./financial-statements.service").FinancialRow[];
            cashflow: import("./financial-statements.service").FinancialRow[];
        };
        status: string;
        source: {
            name: string;
            url: string;
        };
        earningsChart: any;
        interimLabel: string;
        singleQuarter: {
            income: import("./financial-statements.service").FinancialRow[];
            balance: import("./financial-statements.service").FinancialRow[];
            cashflow: import("./financial-statements.service").FinancialRow[];
        };
        trailingYear: {
            income: import("./financial-statements.service").FinancialRow[];
            balance: import("./financial-statements.service").FinancialRow[];
            cashflow: import("./financial-statements.service").FinancialRow[];
        };
    }>;
}
