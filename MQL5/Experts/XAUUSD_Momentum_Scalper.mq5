#property strict
#property version "1.00"
#property description "Autonomous tick-momentum scalper for XAUUSD with persistent capital protection."
#property description "Use closed-bar data for context and real ticks for execution. No profit is guaranteed."
#property description "Backtest with real ticks. Set TesterServerGMTOffsetSeconds to trade-server time minus GMT."
#property description "Manual news entries use comma-separated trade-server times. Tester state is isolated per pass."
#include <Trade/Trade.mqh>
#define TICK_BUFFER_SIZE 512
#define DASHBOARD_WIDTH 520
#define DASHBOARD_HEIGHT 720
input long InpMagicNumber = 481516;
input bool InpTradingEnabled = true;
input bool InpEmergencyStop = false;
input bool InpUseFixedLot = false;
input double InpFixedLot = 0.01;
input double InpRiskPercent = 0.5;
input double InpMaxAggregateRiskPercent = 2.0;
input double InpMaxMarginUsagePercent = 25.0;
input double InpMinMarginLevelPercent = 150.0;
input double InpMaxLotSize = 5.0;
input int InpMaxPositions = 1;
input int InpMaxTradesPerDay = 10;
input double InpMaxDailyLossPercent = 2.0;
input double InpMaxDrawdownPercent = 5.0;
input int InpMaxConsecutiveLosses = 3;
input int InpLossPauseMinutes = 60;
input int InpEntryCooldownSeconds = 60;
input int InpExitCooldownSeconds = 45;
input int InpFailureCooldownSeconds = 15;
input int InpMaxExecutionFailures = 3;
input int InpFailurePauseMinutes = 15;
input int InpFastWindowMs = 1200;
input int InpSlowWindowMs = 5000;
input int InpMinTickCount = 25;
input double InpMinTickFrequency = 2.0;
input int InpMinTickVolume = 10;
input double InpVelocityATRPerSecond = 0.08;
input double InpMinVelocityPointsPerSecond = 0.5;
input double InpAccelerationFactor = 0.65;
input double InpPressureThreshold = 0.25;
input double InpMaxNoiseRatio = 8.0;
input double InpEntryConfidence = 65.0;
input double InpExitConfidence = 35.0;
input double InpReversalExitConfidence = 70.0;
input int InpRequiredSignalStreak = 3;
input int InpSignalEvaluationMs = 100;
input int InpExecutionDelayMs = 50;
input int InpWeakExitConfirmationMs = 1500;
input int InpMinPositionAgeForSignalExitSec = 8;
input bool InpRequireBreakout = true;
input int InpBreakoutLookback = 20;
input double InpMinBreakoutATR = 0.03;
input double InpMaxBreakoutATR = 1.25;
input double InpMaxExtensionATR = 1.8;
input int InpATRPeriod = 14;
input double InpMinATRPoints = 5.0;
input double InpMaxATRPoints = 1000.0;
input double InpSLATR = 1.8;
input double InpMaxSLATR = 3.5;
input double InpTPATR = 3.0;
input double InpRewardRisk = 1.5;
input double InpMaxTPATR = 6.0;
input int InpMinStopBufferPoints = 10;
input bool InpUseM5TrendFilter = true;
input int InpM5FastEMA = 20;
input int InpM5SlowEMA = 50;
input bool InpUseADXFilter = true;
input int InpADXPeriod = 14;
input double InpMinADX = 18.0;
input int InpM1EMAPeriod = 20;
input double InpMaxSpreadPoints = 100.0;
input double InpSpreadATRFactor = 1.5;
input double InpMinDynamicSpreadPoints = 25.0;
input double InpMaxTickJumpATR = 1.25;
input int InpMaxSlippagePoints = 30;
input double InpSlippageCostPoints = 5.0;
input double InpCommissionPerLotRoundTurn = 0.0;
input bool InpUseSessionFilter = true;
input int InpTesterServerGMTOffsetSeconds = 0;
input bool InpTradeLondon = true;
input bool InpTradeNewYork = true;
input bool InpTradeAsia = false;
input double InpLondonStartUTC = 7.0;
input double InpLondonEndUTC = 16.0;
input double InpNewYorkStartUTC = 13.0;
input double InpNewYorkEndUTC = 21.0;
input double InpAsiaStartUTC = 0.0;
input double InpAsiaEndUTC = 7.0;
input bool InpUseNewsFilter = true;
input string InpNewsCurrencies = "USD";
input int InpNewsBeforeMinutes = 30;
input int InpNewsAfterMinutes = 15;
input int InpNewsRefreshMinutes = 30;
input string InpNewsServerBlackouts = "";
input bool InpBlockWhenNewsUnavailable = false;
input double InpBreakEvenR = 1.0;
input double InpBreakEvenBufferPoints = 5.0;
input double InpTrailStartR = 1.5;
input double InpTrailATR = 1.5;
input double InpTrailStepPoints = 10.0;
input int InpMaxTradeDurationMinutes = 30;
input bool InpShowDashboard = true;
input bool InpEnableLogging = true;
input int InpDashboardX = 12;
input int InpDashboardY = 12;
struct TickPoint { ulong TimeMsc; double Bid; double Ask; double Mid; long Volume; };
struct MomentumMetrics
{
   bool Valid; bool VolumeAvailable; int TickCount; double Mid; double Velocity; double PreviousVelocity;
   double Acceleration; double SlowVelocity; double TickFrequency; double TickVolume; double DirectionalPressure;
   double NoiseRatio; double MaxTickJumpATR; double SpreadPoints; double ATRPoints; double DynamicSpreadPoints;
   double VelocityThreshold; double AccelerationThreshold; double BuyConfidence; double SellConfidence;
   double BreakoutUpATR; double BreakoutDownATR; double ExtensionATR; ulong LastUpdateMsc;
};
struct BarCache
{
   bool Valid; datetime M1Time; datetime M5Time; double ATR; double EMA; double M5Fast; double M5Slow;
   double M5Close; double ADX; double PlusDI; double MinusDI; double RecentHigh; double RecentLow;
};
struct RiskState
{
   bool FirstRun; bool Emergency; bool UserPaused; bool RiskLock; bool DailyLock; int DayKey; int LossStreak;
   int TradesToday; int ExecutionFailures; double HighEquity; double MaxDrawdownSeen; double MaxDrawdownMoney; double CurrentDrawdownPercent;
   double DayStartBalance; double DailyPL; double DailyLossPercent; double RiskMultiplier; datetime PauseUntil;
   datetime LastEntry; datetime LastExit; datetime LastFailure; ulong LastDealTicket;
};
struct TradeStats { int Trades; int Wins; int Losses; double TotalPL; double GrossProfit; double GrossLoss; };
struct LotPlan
{
   double Lots; double RiskMoney; double RiskPercent; double RiskPerLot; double MarginRequired; double SLDistance; string Reason;
};
struct PositionState
{
   ulong Identifier; ulong Ticket; int Direction; double OriginalSL; double InitialRiskPrice; double ExtremePrice;
   datetime OpenTime; ulong WeakSinceMsc; bool BreakEven;
};
CTrade g_trade;
MqlTick g_tick;
TickPoint g_ticks[TICK_BUFFER_SIZE];
MomentumMetrics g_metrics;
BarCache g_bars;
RiskState g_risk;
TradeStats g_stats;
LotPlan g_indicative_plan;
PositionState g_states[];
datetime g_news_times[];
datetime g_manual_news[];
string g_news_currencies[];
string g_prefix = "";
string g_dash_prefix = "";
string g_last_reason = "";
datetime g_last_reason_time = 0;
datetime g_last_log_time = 0;
datetime g_last_risk_update = 0;
datetime g_last_deal_scan = 0;
datetime g_last_dashboard_update = 0;
datetime g_last_cash_update = 0;
datetime g_last_news_refresh = 0;
datetime g_last_bar_error_log = 0;
datetime g_last_trail_log = 0;
datetime g_reset_armed_until = 0;
datetime g_last_state_save = 0;
datetime g_last_close_attempt = 0;
ulong g_last_close_ticket = 0;
int g_tick_head = 0;
int g_tick_count = 0;
int g_atr_m1 = INVALID_HANDLE;
int g_ema_m1 = INVALID_HANDLE;
int g_ema_m5_fast = INVALID_HANDLE;
int g_ema_m5_slow = INVALID_HANDLE;
int g_adx_m5 = INVALID_HANDLE;
int g_server_gmt_offset = 0;
int g_buy_streak = 0;
int g_sell_streak = 0;
ulong g_buy_signal_since = 0;
ulong g_sell_signal_since = 0;
ulong g_last_signal_evaluation = 0;
double g_point_value_per_lot = 0.0;
double g_contract_size = 0.0;
double g_tick_value = 0.0;
double g_tick_size = 0.0;
long g_leverage = 0;
bool g_news_available = false;
bool g_state_save_failed = false;
bool g_persistence_healthy = true;
bool g_initialized = false;
double Clamp01(const double value) { if(value <= 0.0) return 0.0; if(value >= 1.0) return 1.0; return value; }
double Clamp(const double value, const double minimum, const double maximum) { return MathMax(minimum, MathMin(maximum, value)); }
bool IsTester() { return (bool)MQLInfoInteger(MQL_TESTER); }
bool IsOptimization() { return (bool)MQLInfoInteger(MQL_OPTIMIZATION); }
void LogMessage(const string message)
{
   if(InpEnableLogging && !IsOptimization())
      PrintFormat("%s | %s", TimeToString(TimeCurrent(), TIME_DATE | TIME_MINUTES | TIME_SECONDS), message);
}
void SetReason(const string reason, const bool write_log)
{
   datetime now = TimeCurrent();
   bool changed = (reason != g_last_reason);
   g_last_reason = reason;
   g_last_reason_time = now;
   if(write_log && InpEnableLogging && !IsOptimization() && (changed || now - g_last_log_time >= 5))
   {
      LogMessage(reason);
      g_last_log_time = now;
   }
}
string StateKey(const string name) { return g_prefix + name; }
string PositionKey(const ulong identifier, const string name) { return g_prefix + "P" + IntegerToString((long)identifier) + "_" + name; }
double LoadState(const string name, const double default_value)
{
   if(IsTester()) return default_value;
   string key = StateKey(name);
   if(GlobalVariableCheck(key)) return GlobalVariableGet(key);
   return default_value;
}
double LoadPositionValue(const ulong identifier, const string name, const double default_value)
{
   if(IsTester()) return default_value;
   string key = PositionKey(identifier, name);
   if(GlobalVariableCheck(key)) return GlobalVariableGet(key);
   return default_value;
}
void SaveStateValue(const string name, const double value)
{
   if(IsTester()) return;
   if(GlobalVariableSet(StateKey(name), value) == 0) { g_state_save_failed = true; g_persistence_healthy = false; }
}
void SavePositionValue(const ulong identifier, const string name, const double value)
{
   if(IsTester()) return;
   if(GlobalVariableSet(PositionKey(identifier, name), value) == 0) { g_state_save_failed = true; g_persistence_healthy = false; }
}
void SaveRiskState()
{
   SaveStateValue("Version", 1.0);
   SaveStateValue("Emergency", g_risk.Emergency ? 1.0 : 0.0);
   SaveStateValue("UserPaused", g_risk.UserPaused ? 1.0 : 0.0);
   SaveStateValue("RiskLock", g_risk.RiskLock ? 1.0 : 0.0);
   SaveStateValue("DayKey", g_risk.DayKey);
   SaveStateValue("LossStreak", g_risk.LossStreak);
   SaveStateValue("TradesToday", g_risk.TradesToday);
   SaveStateValue("ExecutionFailures", g_risk.ExecutionFailures);
   SaveStateValue("HighEquity", g_risk.HighEquity);
   SaveStateValue("MaxDD", g_risk.MaxDrawdownSeen);
   SaveStateValue("MaxDDMoney", g_risk.MaxDrawdownMoney);
   SaveStateValue("PauseUntil", (double)g_risk.PauseUntil);
   SaveStateValue("LastEntry", (double)g_risk.LastEntry);
   SaveStateValue("LastExit", (double)g_risk.LastExit);
   SaveStateValue("LastFailure", (double)g_risk.LastFailure);
   SaveStateValue("LastDeal", (double)g_risk.LastDealTicket);
   for(int i = 0; i < ArraySize(g_states); i++)
   {
      SavePositionValue(g_states[i].Identifier, "OSL", g_states[i].OriginalSL);
      SavePositionValue(g_states[i].Identifier, "IR", g_states[i].InitialRiskPrice);
      SavePositionValue(g_states[i].Identifier, "EXT", g_states[i].ExtremePrice);
   }
   g_last_state_save = TimeCurrent();
   if(g_state_save_failed)
   {
      LogMessage("Persistent state write failed; check terminal Global Variables permissions.");
      g_state_save_failed = false;
   }
}
int CalendarDayKey(const datetime value)
{
   MqlDateTime parts; TimeToStruct(value, parts);
   return parts.year * 10000 + parts.mon * 100 + parts.day;
}
void InitializeRiskState()
{
   g_prefix = "XMS_" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + "_" + IntegerToString(InpMagicNumber) + "_";
   g_dash_prefix = "XMS_DASH_" + IntegerToString(InpMagicNumber) + "_";
   g_risk.FirstRun = IsTester() || !GlobalVariableCheck(StateKey("Version"));
   double equity = AccountInfoDouble(ACCOUNT_EQUITY);
   g_risk.Emergency = (LoadState("Emergency", 0.0) != 0.0) || InpEmergencyStop;
   g_risk.UserPaused = (LoadState("UserPaused", 0.0) != 0.0);
   g_risk.RiskLock = (LoadState("RiskLock", 0.0) != 0.0);
   g_risk.DailyLock = false;
   g_risk.DayKey = (int)LoadState("DayKey", 0.0);
   g_risk.LossStreak = (int)LoadState("LossStreak", 0.0);
   g_risk.TradesToday = (int)LoadState("TradesToday", 0.0);
   g_risk.ExecutionFailures = (int)LoadState("ExecutionFailures", 0.0);
   g_risk.HighEquity = LoadState("HighEquity", equity);
   if(g_risk.HighEquity <= 0.0) g_risk.HighEquity = equity;
   g_risk.MaxDrawdownSeen = LoadState("MaxDD", 0.0);
   g_risk.MaxDrawdownMoney = LoadState("MaxDDMoney", 0.0);
   g_risk.CurrentDrawdownPercent = 0.0;
   g_risk.DayStartBalance = AccountInfoDouble(ACCOUNT_BALANCE);
   g_risk.DailyPL = 0.0; g_risk.DailyLossPercent = 0.0; g_risk.RiskMultiplier = 1.0;
   g_risk.PauseUntil = (datetime)(long)LoadState("PauseUntil", 0.0);
   g_risk.LastEntry = (datetime)(long)LoadState("LastEntry", 0.0);
   g_risk.LastExit = (datetime)(long)LoadState("LastExit", 0.0);
   g_risk.LastFailure = (datetime)(long)LoadState("LastFailure", 0.0);
   g_risk.LastDealTicket = (ulong)LoadState("LastDeal", 0.0);
   int today = CalendarDayKey(TimeCurrent());
   if(g_risk.DayKey != today) { g_risk.DayKey = today; g_risk.TradesToday = 0; g_risk.DailyLock = false; }
   SaveRiskState();
}
bool ValidateInputs()
{
   bool valid = true;
   if(InpMagicNumber <= 0) valid = false;
   if(InpRiskPercent <= 0.0 || InpRiskPercent > 10.0 || InpMaxAggregateRiskPercent <= 0.0 || InpMaxAggregateRiskPercent > 100.0) valid = false;
   if(InpMaxDailyLossPercent <= 0.0 || InpMaxDrawdownPercent <= 0.0 || InpMaxDrawdownPercent > 100.0) valid = false;
   if(InpMaxMarginUsagePercent <= 0.0 || InpMaxMarginUsagePercent > 100.0 || InpMinMarginLevelPercent < 100.0) valid = false;
   if(InpMaxPositions < 1 || InpMaxTradesPerDay < 1 || InpMaxLotSize <= 0.0) valid = false;
   if(InpUseFixedLot && InpFixedLot <= 0.0) valid = false;
   if(InpFastWindowMs < 200 || InpSlowWindowMs < InpFastWindowMs * 2) valid = false;
   if(InpVelocityATRPerSecond <= 0.0 || InpMinVelocityPointsPerSecond < 0.0 || InpAccelerationFactor <= 0.0 || InpPressureThreshold <= 0.0 || InpPressureThreshold > 1.0) valid = false;
   if(InpMaxNoiseRatio < 1.0) valid = false;
   if(InpMinTickFrequency <= 0.0 || InpMinTickVolume < 0 || InpMaxTickJumpATR <= 0.0) valid = false;
   if(InpExecutionDelayMs < 0 || InpWeakExitConfirmationMs < 0 || InpMinPositionAgeForSignalExitSec < 0) valid = false;
   if(InpEntryCooldownSeconds < 0 || InpExitCooldownSeconds < 0 || InpFailureCooldownSeconds < 0) valid = false;
   if(InpMinTickCount < 5 || InpRequiredSignalStreak < 1 || InpSignalEvaluationMs < 0) valid = false;
   if(InpEntryConfidence <= 0.0 || InpEntryConfidence > 100.0 || InpExitConfidence < 0.0 || InpExitConfidence >= InpEntryConfidence) valid = false;
   if(InpReversalExitConfidence < 0.0 || InpReversalExitConfidence > 100.0) valid = false;
   if(InpATRPeriod < 1 || InpM1EMAPeriod < 1 || InpM5FastEMA < 1 || InpM5SlowEMA <= InpM5FastEMA || InpADXPeriod < 1) valid = false;
   if(InpBreakoutLookback < 2 || InpMinATRPoints <= 0.0 || InpMaxATRPoints <= InpMinATRPoints) valid = false;
   if(InpSLATR <= 0.0 || InpMaxSLATR < InpSLATR || InpTPATR <= 0.0 || InpMaxTPATR < InpTPATR || InpRewardRisk <= 0.0) valid = false;
   if(InpMinBreakoutATR < 0.0 || InpMaxBreakoutATR <= InpMinBreakoutATR || InpMaxExtensionATR <= 0.0) valid = false;
   if(InpMaxSpreadPoints <= 0.0 || InpSpreadATRFactor <= 0.0 || InpMinDynamicSpreadPoints < 0.0) valid = false;
   if(InpMaxSlippagePoints < 0 || InpSlippageCostPoints < 0.0 || InpCommissionPerLotRoundTurn < 0.0) valid = false;
   if(InpNewsBeforeMinutes < 0 || InpNewsAfterMinutes < 0 || InpNewsRefreshMinutes < 1) valid = false;
   if(InpTesterServerGMTOffsetSeconds < -86400 || InpTesterServerGMTOffsetSeconds > 86400) valid = false;
   if(InpLondonStartUTC < 0.0 || InpLondonStartUTC > 24.0 || InpLondonEndUTC < 0.0 || InpLondonEndUTC > 24.0 || InpNewYorkStartUTC < 0.0 || InpNewYorkStartUTC > 24.0 || InpNewYorkEndUTC < 0.0 || InpNewYorkEndUTC > 24.0 || InpAsiaStartUTC < 0.0 || InpAsiaStartUTC > 24.0 || InpAsiaEndUTC < 0.0 || InpAsiaEndUTC > 24.0) valid = false;
   if(InpBreakEvenR <= 0.0 || InpTrailStartR <= 0.0 || InpTrailATR <= 0.0 || InpTrailStepPoints < 0.0) valid = false;
   if(InpMaxConsecutiveLosses < 0 || InpLossPauseMinutes < 0 || InpMaxExecutionFailures < 1 || InpFailurePauseMinutes < 0) valid = false;
   if(InpMaxTradeDurationMinutes < 0 || InpDashboardX < 0 || InpDashboardY < 0) valid = false;
   if(!valid) Print("XAUUSD Momentum Scalper: invalid input configuration. Trading is disabled.");
   return valid;
}
bool CreateIndicators()
{
   g_atr_m1 = iATR(_Symbol, PERIOD_M1, InpATRPeriod);
   g_ema_m1 = iMA(_Symbol, PERIOD_M1, InpM1EMAPeriod, 0, MODE_EMA, PRICE_CLOSE);
   g_ema_m5_fast = iMA(_Symbol, PERIOD_M5, InpM5FastEMA, 0, MODE_EMA, PRICE_CLOSE);
   g_ema_m5_slow = iMA(_Symbol, PERIOD_M5, InpM5SlowEMA, 0, MODE_EMA, PRICE_CLOSE);
   g_adx_m5 = iADX(_Symbol, PERIOD_M5, InpADXPeriod);
   return g_atr_m1 != INVALID_HANDLE && g_ema_m1 != INVALID_HANDLE && g_ema_m5_fast != INVALID_HANDLE && g_ema_m5_slow != INVALID_HANDLE && g_adx_m5 != INVALID_HANDLE;
}
void ReleaseIndicators()
{
   if(g_atr_m1 != INVALID_HANDLE) IndicatorRelease(g_atr_m1);
   if(g_ema_m1 != INVALID_HANDLE) IndicatorRelease(g_ema_m1);
   if(g_ema_m5_fast != INVALID_HANDLE) IndicatorRelease(g_ema_m5_fast);
   if(g_ema_m5_slow != INVALID_HANDLE) IndicatorRelease(g_ema_m5_slow);
   if(g_adx_m5 != INVALID_HANDLE) IndicatorRelease(g_adx_m5);
   g_atr_m1 = INVALID_HANDLE; g_ema_m1 = INVALID_HANDLE; g_ema_m5_fast = INVALID_HANDLE; g_ema_m5_slow = INVALID_HANDLE; g_adx_m5 = INVALID_HANDLE;
}
bool CopyOne(const int handle, const int buffer_index, const int shift, double &value)
{
   double values[];
   if(CopyBuffer(handle, buffer_index, shift, 1, values) != 1) return false;
   value = values[0];
   return true;
}
void UpdateBarCache()
{
   datetime m1_time = iTime(_Symbol, PERIOD_M1, 0);
   datetime m5_time = iTime(_Symbol, PERIOD_M5, 0);
   if(g_bars.Valid && m1_time == g_bars.M1Time && m5_time == g_bars.M5Time) return;
   bool ok = true;
   if(m1_time != g_bars.M1Time || !g_bars.Valid)
   {
      double highs[]; double lows[];
      ok = CopyOne(g_atr_m1, 0, 1, g_bars.ATR);
      ok = CopyOne(g_ema_m1, 0, 1, g_bars.EMA) && ok;
      if(CopyHigh(_Symbol, PERIOD_M1, 1, InpBreakoutLookback, highs) == InpBreakoutLookback && CopyLow(_Symbol, PERIOD_M1, 1, InpBreakoutLookback, lows) == InpBreakoutLookback)
      {
         g_bars.RecentHigh = highs[ArrayMaximum(highs)];
         g_bars.RecentLow = lows[ArrayMinimum(lows)];
      }
      else ok = false;
      if(ok) g_bars.M1Time = m1_time;
   }
   if(m5_time != g_bars.M5Time || !g_bars.Valid)
   {
      double closes[];
      ok = CopyOne(g_ema_m5_fast, 0, 1, g_bars.M5Fast) && ok;
      ok = CopyOne(g_ema_m5_slow, 0, 1, g_bars.M5Slow) && ok;
      ok = CopyOne(g_adx_m5, 0, 1, g_bars.ADX) && ok;
      ok = CopyOne(g_adx_m5, 1, 1, g_bars.PlusDI) && ok;
      ok = CopyOne(g_adx_m5, 2, 1, g_bars.MinusDI) && ok;
      if(CopyClose(_Symbol, PERIOD_M5, 1, 1, closes) == 1) g_bars.M5Close = closes[0];
      else ok = false;
      if(ok) g_bars.M5Time = m5_time;
   }
   g_bars.Valid = ok && g_bars.ATR > 0.0 && g_bars.RecentHigh > 0.0 && g_bars.RecentLow > 0.0;
   if(!g_bars.Valid && TimeCurrent() - g_last_bar_error_log >= 10)
   {
      LogMessage(StringFormat("Indicator cache not ready. Error %d. Closed-bar data will be retried.", GetLastError()));
      g_last_bar_error_log = TimeCurrent();
   }
}
void StoreTick(const MqlTick &tick, const ulong time_msc)
{
   if(g_tick_count > 0)
   {
      int previous = (g_tick_head - 1 + TICK_BUFFER_SIZE) % TICK_BUFFER_SIZE;
      if(g_ticks[previous].TimeMsc == time_msc && g_ticks[previous].Bid == tick.bid && g_ticks[previous].Ask == tick.ask) return;
   }
   TickPoint point;
   point.TimeMsc = time_msc; point.Bid = tick.bid; point.Ask = tick.ask;
   point.Mid = (tick.bid + tick.ask) * 0.5; point.Volume = tick.volume;
   g_ticks[g_tick_head] = point;
   g_tick_head = (g_tick_head + 1) % TICK_BUFFER_SIZE;
   if(g_tick_count < TICK_BUFFER_SIZE) g_tick_count++;
}
double MidAtOrBefore(const ulong target, ulong &actual_time)
{
   int oldest = (g_tick_head - g_tick_count + TICK_BUFFER_SIZE) % TICK_BUFFER_SIZE;
   double result = g_ticks[oldest].Mid;
   actual_time = g_ticks[oldest].TimeMsc;
   for(int i = 0; i < g_tick_count; i++)
   {
      int index = (oldest + i) % TICK_BUFFER_SIZE;
      if(g_ticks[index].TimeMsc <= target) { result = g_ticks[index].Mid; actual_time = g_ticks[index].TimeMsc; }
      else break;
   }
   return result;
}
double DirectionScore(const int direction)
{
   double velocity = direction * g_metrics.Velocity;
   double acceleration = direction * g_metrics.Acceleration;
   double pressure = direction * g_metrics.DirectionalPressure;
   double breakout = direction > 0 ? g_metrics.BreakoutUpATR : g_metrics.BreakoutDownATR;
   double velocity_score = Clamp01(velocity / MathMax(g_metrics.VelocityThreshold, _Point));
   double acceleration_score = Clamp01(acceleration / MathMax(g_metrics.AccelerationThreshold, _Point * 0.01));
   double pressure_score = Clamp01(pressure / MathMax(InpPressureThreshold, 0.01));
   double breakout_score = Clamp01((breakout - InpMinBreakoutATR) / MathMax(InpMaxBreakoutATR - InpMinBreakoutATR, 0.01));
   double activity_score = Clamp01(g_metrics.TickFrequency / MathMax(InpMinTickFrequency * 2.0, 0.1));
   return 100.0 * (0.30 * velocity_score + 0.20 * acceleration_score + 0.25 * pressure_score + 0.15 * breakout_score + 0.10 * activity_score);
}
void UpdateMetrics(const MqlTick &tick)
{
   g_metrics.Valid = false;
   if(tick.bid <= 0.0 || tick.ask <= 0.0 || tick.ask < tick.bid || !g_bars.Valid) return;
   ulong now_msc = tick.time_msc;
   if(now_msc == 0) now_msc = (ulong)TimeCurrent() * 1000;
   StoreTick(tick, now_msc);
   if(g_tick_count < 5) return;
   int oldest = (g_tick_head - g_tick_count + TICK_BUFFER_SIZE) % TICK_BUFFER_SIZE;
   if(now_msc <= g_ticks[oldest].TimeMsc || now_msc - g_ticks[oldest].TimeMsc < 3000) return;
   ulong fast_target = now_msc > (ulong)InpFastWindowMs ? now_msc - (ulong)InpFastWindowMs : 0;
   ulong previous_target = now_msc > (ulong)(InpFastWindowMs * 2) ? now_msc - (ulong)(InpFastWindowMs * 2) : 0;
   ulong slow_target = now_msc > (ulong)InpSlowWindowMs ? now_msc - (ulong)InpSlowWindowMs : 0;
   ulong fast_time = 0; ulong previous_time = 0; ulong slow_time = 0;
   double mid_fast = MidAtOrBefore(fast_target, fast_time);
   double mid_previous = MidAtOrBefore(previous_target, previous_time);
   double mid_slow = MidAtOrBefore(slow_target, slow_time);
   double mid = (tick.bid + tick.ask) * 0.5;
   double fast_seconds = (double)(now_msc - fast_time) / 1000.0;
   double previous_seconds = (double)(fast_time - previous_time) / 1000.0;
   double slow_seconds = (double)(now_msc - slow_time) / 1000.0;
   if(fast_seconds < 0.2 || previous_seconds < 0.2 || slow_seconds < 0.5) return;
   g_metrics.Mid = mid;
   g_metrics.Velocity = (mid - mid_fast) / fast_seconds;
   g_metrics.PreviousVelocity = (mid_fast - mid_previous) / previous_seconds;
   g_metrics.Acceleration = (g_metrics.Velocity - g_metrics.PreviousVelocity) / MathMax(0.25, (fast_seconds + previous_seconds) * 0.5);
   g_metrics.SlowVelocity = (mid - mid_slow) / slow_seconds;
   ulong window_start = now_msc > (ulong)InpSlowWindowMs ? now_msc - (ulong)InpSlowWindowMs : 0;
   int count = 0; double volume = 0.0; double up_move = 0.0; double down_move = 0.0;
   double total_move = 0.0; double net_move = 0.0; double max_jump = 0.0; double previous_mid = 0.0;
   ulong first_time = now_msc; bool volume_available = false;
   for(int i = 0; i < g_tick_count; i++)
   {
      int index = (oldest + i) % TICK_BUFFER_SIZE;
      if(g_ticks[index].TimeMsc < window_start) continue;
      if(count == 0) { first_time = g_ticks[index].TimeMsc; previous_mid = g_ticks[index].Mid; }
      else
      {
         double delta = g_ticks[index].Mid - previous_mid;
         double movement = MathAbs(delta);
         total_move += movement; net_move += delta;
         if(delta > 0.0) up_move += movement;
         else if(delta < 0.0) down_move += movement;
         max_jump = MathMax(max_jump, movement);
         previous_mid = g_ticks[index].Mid;
      }
      if(g_ticks[index].Volume > 0) { volume += (double)g_ticks[index].Volume; volume_available = true; }
      count++;
   }
   double window_seconds = (double)(now_msc - first_time) / 1000.0;
   if(count < 2 || window_seconds <= 0.0) return;
   g_metrics.TickCount = count;
   g_metrics.TickFrequency = (double)count / window_seconds;
   g_metrics.TickVolume = volume;
   g_metrics.VolumeAvailable = volume_available;
   g_metrics.DirectionalPressure = total_move > 0.0 ? (up_move - down_move) / total_move : 0.0;
   g_metrics.NoiseRatio = total_move > 0.0 ? total_move / MathMax(MathAbs(net_move), _Point) : 0.0;
   g_metrics.MaxTickJumpATR = max_jump / g_bars.ATR;
   g_metrics.SpreadPoints = (tick.ask - tick.bid) / _Point;
   g_metrics.ATRPoints = g_bars.ATR / _Point;
   g_metrics.DynamicSpreadPoints = MathMin(InpMaxSpreadPoints, MathMax(InpMinDynamicSpreadPoints, g_metrics.ATRPoints * InpSpreadATRFactor));
   double spread_adjustment = 1.0 + MathMin(2.0, g_metrics.SpreadPoints / MathMax(g_metrics.ATRPoints, 1.0)) * 0.15;
   g_metrics.VelocityThreshold = MathMax(g_bars.ATR * InpVelocityATRPerSecond, InpMinVelocityPointsPerSecond * _Point) * spread_adjustment;
   g_metrics.AccelerationThreshold = g_metrics.VelocityThreshold / ((double)InpFastWindowMs / 1000.0) * InpAccelerationFactor;
   g_metrics.BreakoutUpATR = (tick.ask - g_bars.RecentHigh) / g_bars.ATR;
   g_metrics.BreakoutDownATR = (g_bars.RecentLow - tick.bid) / g_bars.ATR;
   g_metrics.ExtensionATR = MathAbs(mid - g_bars.EMA) / g_bars.ATR;
   g_metrics.BuyConfidence = DirectionScore(1);
   g_metrics.SellConfidence = DirectionScore(-1);
   g_metrics.LastUpdateMsc = now_msc;
   g_metrics.Valid = true;
}
void UpdateCashValueCache()
{
   double price = g_tick.bid > 0.0 ? g_tick.bid : SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double profit = 0.0;
   g_contract_size = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_CONTRACT_SIZE);
   g_tick_value = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_VALUE);
   g_tick_size = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_SIZE);
   g_leverage = AccountInfoInteger(ACCOUNT_LEVERAGE);
   if(price > 0.0 && OrderCalcProfit(ORDER_TYPE_BUY, _Symbol, 1.0, price, price + _Point, profit)) g_point_value_per_lot = MathAbs(profit);
   else if(g_tick_size > 0.0) g_point_value_per_lot = g_tick_value * _Point / g_tick_size;
   g_last_cash_update = TimeCurrent();
}
double NormalizeTradablePrice(const double price)
{
   double tick_size = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_SIZE);
   if(tick_size <= 0.0) return NormalizeDouble(price, _Digits);
   return NormalizeDouble(MathRound(price / tick_size) * tick_size, _Digits);
}
int VolumeDigits()
{
   double step = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   if(step <= 0.0) return 2;
   for(int digits = 0; digits <= 8; digits++)
   {
      double scaled = step * MathPow(10.0, digits);
      if(MathAbs(scaled - MathRound(scaled)) < 1e-7) return digits;
   }
   return 8;
}
void ClearLotPlan(LotPlan &plan)
{
   plan.Lots = 0.0; plan.RiskMoney = 0.0; plan.RiskPercent = 0.0; plan.RiskPerLot = 0.0;
   plan.MarginRequired = 0.0; plan.SLDistance = 0.0; plan.Reason = "";
}
void CopyLotPlan(const LotPlan &source, LotPlan &target)
{
   target.Lots = source.Lots; target.RiskMoney = source.RiskMoney; target.RiskPercent = source.RiskPercent;
   target.RiskPerLot = source.RiskPerLot; target.MarginRequired = source.MarginRequired;
   target.SLDistance = source.SLDistance; target.Reason = source.Reason;
}
bool IsOwnSelectedPosition() { return PositionGetInteger(POSITION_MAGIC) == InpMagicNumber; }
bool IsOwnCurrentSymbolSelected() { return IsOwnSelectedPosition() && PositionGetString(POSITION_SYMBOL) == _Symbol; }
int CountOwnPositions()
{
   int count = 0;
   for(int i = 0; i < PositionsTotal(); i++) if(PositionGetTicket(i) != 0 && IsOwnSelectedPosition()) count++;
   return count;
}
bool HasAnyPositionOnCurrentSymbol()
{
   for(int i = 0; i < PositionsTotal(); i++) if(PositionGetTicket(i) != 0 && PositionGetString(POSITION_SYMBOL) == _Symbol) return true;
   return false;
}
double CalculateAggregateRisk(bool &unknown_risk)
{
   double total = 0.0;
   unknown_risk = false;
   for(int i = 0; i < PositionsTotal(); i++)
   {
      if(PositionGetTicket(i) == 0 || !IsOwnSelectedPosition()) continue;
      string symbol = PositionGetString(POSITION_SYMBOL);
      double sl = PositionGetDouble(POSITION_SL);
      double volume = PositionGetDouble(POSITION_VOLUME);
      if(sl <= 0.0) { unknown_risk = true; continue; }
      MqlTick tick;
      if(!SymbolInfoTick(symbol, tick)) { unknown_risk = true; continue; }
      bool buy = PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY;
      double close_price = buy ? tick.bid : tick.ask;
      ENUM_ORDER_TYPE action = buy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
      double profit = 0.0;
      if(!OrderCalcProfit(action, symbol, volume, close_price, sl, profit)) { unknown_risk = true; continue; }
      total += MathAbs(profit) + volume * InpCommissionPerLotRoundTurn;
   }
   return total;
}
bool ComputeLotPlan(const int direction, const double entry, const double sl, LotPlan &plan)
{
   ClearLotPlan(plan);
   plan.SLDistance = MathAbs(entry - sl);
   double equity = AccountInfoDouble(ACCOUNT_EQUITY);
   double free_margin = AccountInfoDouble(ACCOUNT_MARGIN_FREE);
   double used_margin = AccountInfoDouble(ACCOUNT_MARGIN);
   if(equity <= 0.0 || entry <= 0.0 || sl <= 0.0 || plan.SLDistance <= 0.0) { plan.Reason = "Invalid equity or stop distance"; return false; }
   bool unknown_risk = false;
   double aggregate_risk = CalculateAggregateRisk(unknown_risk);
   if(unknown_risk) { plan.Reason = "An EA position has unknown or unprotected risk"; return false; }
   double risk_percent = InpRiskPercent * Clamp(g_risk.RiskMultiplier, 0.1, 1.0);
   double risk_budget = equity * risk_percent / 100.0;
   double aggregate_budget = equity * InpMaxAggregateRiskPercent / 100.0;
   risk_budget = MathMin(risk_budget, aggregate_budget - aggregate_risk);
   if(risk_budget <= 0.0) { plan.Reason = "Aggregate risk budget exhausted"; return false; }
   ENUM_ORDER_TYPE action = direction > 0 ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   double one_lot_profit = 0.0; double one_lot_margin = 0.0;
   ResetLastError();
   if(!OrderCalcProfit(action, _Symbol, 1.0, entry, sl, one_lot_profit)) { plan.Reason = StringFormat("OrderCalcProfit failed (%d)", GetLastError()); return false; }
   ResetLastError();
   if(!OrderCalcMargin(action, _Symbol, 1.0, entry, one_lot_margin) || one_lot_margin <= 0.0) { plan.Reason = StringFormat("OrderCalcMargin failed (%d)", GetLastError()); return false; }
   double slippage_price = entry + direction * InpSlippageCostPoints * _Point;
   double slippage_profit = 0.0;
   double slippage_money = InpSlippageCostPoints * g_point_value_per_lot;
   if(OrderCalcProfit(action, _Symbol, 1.0, entry, slippage_price, slippage_profit)) slippage_money = MathAbs(slippage_profit);
   double risk_per_lot = MathAbs(one_lot_profit) + InpCommissionPerLotRoundTurn + slippage_money;
   if(risk_per_lot <= 0.0) { plan.Reason = "Calculated risk per lot is zero"; return false; }
   double risk_lots = risk_budget / risk_per_lot;
   double raw_lots = InpUseFixedLot ? MathMin(InpFixedLot, risk_lots) : risk_lots;
   double margin_budget = MathMin(free_margin, equity * InpMaxMarginUsagePercent / 100.0 - used_margin);
   double margin_level_budget = equity / (InpMinMarginLevelPercent / 100.0) - used_margin;
   margin_budget = MathMin(margin_budget, margin_level_budget);
   if(margin_budget <= 0.0) { plan.Reason = "Insufficient free margin or margin limit reached"; return false; }
   raw_lots = MathMin(raw_lots, margin_budget / one_lot_margin);
   double minimum_lot = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double maximum_lot = MathMin(SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX), InpMaxLotSize);
   double step = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   if(minimum_lot <= 0.0 || maximum_lot <= 0.0 || step <= 0.0) { plan.Reason = "Invalid broker volume specification"; return false; }
   if(minimum_lot * risk_per_lot > risk_budget + 1e-8) { plan.Reason = "Broker minimum lot exceeds the permitted risk budget"; return false; }
   if(raw_lots < minimum_lot) { plan.Reason = "Calculated lot is below broker minimum after risk or margin caps"; return false; }
   double lots = MathFloor((MathMin(raw_lots, maximum_lot) + 1e-10) / step) * step;
   lots = NormalizeDouble(lots, VolumeDigits());
   if(lots < minimum_lot || lots <= 0.0) { plan.Reason = "Normalized lot is below broker minimum"; return false; }
   double actual_risk = lots * risk_per_lot;
   double actual_margin = lots * one_lot_margin;
   double projected_margin = used_margin + actual_margin;
   if(actual_risk > risk_budget + 1e-6 || aggregate_risk + actual_risk > aggregate_budget + 1e-6 || actual_margin > free_margin)
   {
      plan.Reason = "Normalized lot exceeds risk, exposure, or margin limits";
      return false;
   }
   if(projected_margin > 0.0 && equity / projected_margin * 100.0 < InpMinMarginLevelPercent) { plan.Reason = "Projected margin level is below the configured minimum"; return false; }
   plan.Lots = lots; plan.RiskMoney = actual_risk; plan.RiskPercent = actual_risk / equity * 100.0;
   plan.RiskPerLot = risk_per_lot; plan.MarginRequired = actual_margin;
   return true;
}
bool CalculateStops(const int direction, double &sl, double &tp, double &risk_distance)
{
   sl = 0.0; tp = 0.0; risk_distance = 0.0;
   if(!g_bars.Valid || !g_metrics.Valid || g_tick.bid <= 0.0 || g_tick.ask <= 0.0) return false;
   double entry = direction > 0 ? g_tick.ask : g_tick.bid;
   double close_side = direction > 0 ? g_tick.bid : g_tick.ask;
   double atr = g_bars.ATR;
   double broker_stops = (double)SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL) * _Point;
   double minimum_distance = MathMax(broker_stops + _Point, (g_metrics.SpreadPoints + InpMinStopBufferPoints) * _Point);
   minimum_distance = MathMax(minimum_distance, 2.0 * _Point);
   double structure_distance = 0.0;
   if(direction > 0 && g_bars.RecentLow < entry) structure_distance = entry - g_bars.RecentLow + atr * 0.15;
   if(direction < 0 && g_bars.RecentHigh > entry) structure_distance = g_bars.RecentHigh - entry + atr * 0.15;
   double sl_distance = MathMax(atr * InpSLATR, structure_distance);
   sl_distance = MathMin(sl_distance, atr * InpMaxSLATR);
   sl_distance = MathMax(sl_distance, minimum_distance);
   sl = direction > 0 ? close_side - sl_distance : close_side + sl_distance;
   sl = NormalizeTradablePrice(sl);
   risk_distance = MathAbs(entry - sl);
   double tp_distance = MathMax(risk_distance * InpRewardRisk, atr * InpTPATR);
   tp_distance = MathMin(tp_distance, atr * InpMaxTPATR);
   tp_distance = MathMax(tp_distance, minimum_distance);
   tp = direction > 0 ? entry + tp_distance : entry - tp_distance;
   tp = NormalizeTradablePrice(tp);
   double actual_stop_distance = direction > 0 ? g_tick.bid - sl : sl - g_tick.ask;
   double actual_tp_distance = direction > 0 ? tp - g_tick.bid : g_tick.ask - tp;
   double required_entry_distance = broker_stops + _Point;
   if(sl <= 0.0 || tp <= 0.0 || actual_stop_distance < required_entry_distance || actual_tp_distance < required_entry_distance || risk_distance <= 0.0) return false;
   return true;
}
void UpdateDailyPL()
{
   datetime now = TimeCurrent();
   MqlDateTime parts;
   TimeToStruct(now, parts);
   parts.hour = 0; parts.min = 0; parts.sec = 0;
   datetime day_start = StructToTime(parts);
   double realized = 0.0; double cash_flows = 0.0;
   if(HistorySelect(day_start, now))
   {
      for(int i = 0; i < HistoryDealsTotal(); i++)
      {
         ulong ticket = HistoryDealGetTicket(i);
         if(ticket == 0 || !HistoryDealSelect(ticket)) continue;
         long type = HistoryDealGetInteger(ticket, DEAL_TYPE);
         double profit = HistoryDealGetDouble(ticket, DEAL_PROFIT);
         if(type == DEAL_TYPE_BALANCE) cash_flows += profit;
         else if(type == DEAL_TYPE_BUY || type == DEAL_TYPE_SELL)
            realized += profit + HistoryDealGetDouble(ticket, DEAL_SWAP) + HistoryDealGetDouble(ticket, DEAL_COMMISSION) + HistoryDealGetDouble(ticket, DEAL_FEE);
      }
   }
   double balance = AccountInfoDouble(ACCOUNT_BALANCE);
   g_risk.DayStartBalance = MathMax(1.0, balance - realized - cash_flows);
   g_risk.DailyPL = realized + AccountInfoDouble(ACCOUNT_PROFIT);
   g_risk.DailyLossPercent = g_risk.DailyPL < 0.0 ? -g_risk.DailyPL / g_risk.DayStartBalance * 100.0 : 0.0;
}
double CalculateRiskMultiplier()
{
   double multiplier = 1.0;
   if(g_risk.DailyLossPercent >= InpMaxDailyLossPercent * 0.75) multiplier *= 0.25;
   else if(g_risk.DailyLossPercent >= InpMaxDailyLossPercent * 0.50) multiplier *= 0.50;
   if(g_risk.CurrentDrawdownPercent >= InpMaxDrawdownPercent * 0.75) multiplier *= 0.25;
   else if(g_risk.CurrentDrawdownPercent >= InpMaxDrawdownPercent * 0.50) multiplier *= 0.50;
   if(g_risk.LossStreak >= 2) multiplier *= 0.25;
   else if(g_risk.LossStreak == 1) multiplier *= 0.50;
   return Clamp(multiplier, 0.1, 1.0);
}
void UpdateRiskState()
{
   datetime now = TimeCurrent();
   int today = CalendarDayKey(now);
   if(g_risk.DayKey != today)
   {
      g_risk.DayKey = today; g_risk.TradesToday = 0; g_risk.DailyLock = false;
      SetReason("New server day; daily loss lock and trade count reset.", true);
   }
   double equity = AccountInfoDouble(ACCOUNT_EQUITY);
   if(equity <= 0.0) return;
   if(equity > g_risk.HighEquity) g_risk.HighEquity = equity;
   double drawdown_money = MathMax(0.0, g_risk.HighEquity - equity);
   g_risk.CurrentDrawdownPercent = MathMax(0.0, drawdown_money / g_risk.HighEquity * 100.0);
   g_risk.MaxDrawdownSeen = MathMax(g_risk.MaxDrawdownSeen, g_risk.CurrentDrawdownPercent);
   g_risk.MaxDrawdownMoney = MathMax(g_risk.MaxDrawdownMoney, drawdown_money);
   if(now - g_last_risk_update >= 5 || g_last_risk_update == 0) UpdateDailyPL();
   g_risk.RiskMultiplier = CalculateRiskMultiplier();
   if(g_risk.DailyLossPercent >= InpMaxDailyLossPercent && !g_risk.DailyLock)
   {
      g_risk.DailyLock = true;
      SetReason(StringFormat("Daily loss limit reached (%.2f%%). New entries stopped and EA positions will be closed.", g_risk.DailyLossPercent), true);
   }
   if(g_risk.CurrentDrawdownPercent >= InpMaxDrawdownPercent && !g_risk.RiskLock)
   {
      g_risk.RiskLock = true;
      SetReason(StringFormat("Maximum drawdown reached (%.2f%%). Protection is latched.", g_risk.CurrentDrawdownPercent), true);
   }
   if(now - g_last_state_save >= 5) SaveRiskState();
   g_last_risk_update = now;
}
bool TradingBlocked(string &reason)
{
   datetime now = TimeCurrent();
   if(!InpTradingEnabled) { reason = "Trading disabled by input"; return true; }
   if(!g_persistence_healthy) { reason = "Persistent risk-state write failed; trading fail-closed"; return true; }
   if(g_risk.Emergency) { reason = "Emergency stop active"; return true; }
   if(g_risk.RiskLock) { reason = "Drawdown protection latched"; return true; }
   if(g_risk.DailyLock) { reason = "Daily loss limit active"; return true; }
   if(g_risk.UserPaused) { reason = "User pause active"; return true; }
   if(now < g_risk.PauseUntil) { reason = "Timed risk pause active"; return true; }
   if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) || !MQLInfoInteger(MQL_TRADE_ALLOWED) || !AccountInfoInteger(ACCOUNT_TRADE_ALLOWED))
   {
      reason = "Algorithmic or account trading is disabled";
      return true;
   }
   reason = "";
   return false;
}
void ParseNewsInputs()
{
   string currency_parts[];
   int currency_count = StringSplit(InpNewsCurrencies, ',', currency_parts);
   ArrayResize(g_news_currencies, 0);
   for(int i = 0; i < currency_count; i++)
   {
      StringTrim(currency_parts[i]);
      if(currency_parts[i] != "")
      {
         int size = ArraySize(g_news_currencies);
         ArrayResize(g_news_currencies, size + 1);
         g_news_currencies[size] = currency_parts[i];
      }
   }
   string news_parts[];
   int news_count = StringSplit(InpNewsServerBlackouts, ',', news_parts);
   ArrayResize(g_manual_news, 0);
   for(int i = 0; i < news_count; i++)
   {
      StringTrim(news_parts[i]);
      if(news_parts[i] != "")
      {
         datetime value = StringToTime(news_parts[i]);
         if(value > 0)
         {
            int size = ArraySize(g_manual_news);
            ArrayResize(g_manual_news, size + 1);
            g_manual_news[size] = value;
         }
         else LogMessage("Invalid manual news blackout: " + news_parts[i]);
      }
   }
}
void RefreshNewsCache()
{
   g_last_news_refresh = TimeCurrent();
   if(!InpUseNewsFilter || IsTester()) return;
   datetime now = TimeCurrent();
   int window_seconds = (InpNewsBeforeMinutes + InpNewsAfterMinutes) * 60 + 3600;
   int currency_count = ArraySize(g_news_currencies);
   int query_count = currency_count > 0 ? currency_count : 1;
   bool all_queries_succeeded = true;
   ArrayResize(g_news_times, 0);
   for(int currency_index = 0; currency_index < query_count; currency_index++)
   {
      string currency = currency_count > 0 ? g_news_currencies[currency_index] : "";
      MqlCalendarValue values[];
      ResetLastError();
      int received = CalendarValueHistory(values, now - window_seconds, now + window_seconds, NULL, currency);
      if(received < 0)
      {
         all_queries_succeeded = false;
         continue;
      }
      for(int i = 0; i < ArraySize(values); i++)
      {
         MqlCalendarEvent calendar_event;
         if(!CalendarEventById(values[i].event_id, calendar_event)) continue;
         if(calendar_event.importance != CALENDAR_IMPORTANCE_HIGH) continue;
         bool exists = false;
         for(int j = 0; j < ArraySize(g_news_times); j++) if(g_news_times[j] == values[i].time) { exists = true; break; }
         if(!exists)
         {
            int size = ArraySize(g_news_times);
            ArrayResize(g_news_times, size + 1);
            g_news_times[size] = values[i].time;
         }
      }
   }
   g_news_available = all_queries_succeeded;
   if(!all_queries_succeeded) LogMessage(StringFormat("Economic calendar unavailable (%d). Manual blackouts remain active.", GetLastError()));
}
bool IsNewsBlocked()
{
   if(!InpUseNewsFilter) return false;
   datetime now = TimeCurrent();
   int before = InpNewsBeforeMinutes * 60; int after = InpNewsAfterMinutes * 60;
   for(int i = 0; i < ArraySize(g_news_times); i++) if(now >= g_news_times[i] - before && now <= g_news_times[i] + after) return true;
   for(int i = 0; i < ArraySize(g_manual_news); i++) if(now >= g_manual_news[i] - before && now <= g_manual_news[i] + after) return true;
   return false;
}
bool NewsDataUnavailable()
{
   if(!InpUseNewsFilter) return false;
   if(IsTester()) return ArraySize(g_manual_news) == 0;
   return !g_news_available;
}
bool SessionMatches(const double start, const double end, const double hour)
{
   if(end > start) return hour >= start && hour < end;
   return hour >= start || hour < end;
}
bool IsTradeSessionOpen()
{
   if(!InpUseSessionFilter) return true;
   datetime gmt = IsTester() ? TimeCurrent() - InpTesterServerGMTOffsetSeconds : TimeGMT();
   if(gmt <= 0) gmt = TimeCurrent() - g_server_gmt_offset;
   MqlDateTime parts;
   TimeToStruct(gmt, parts);
   double hour = parts.hour + parts.min / 60.0;
   if(InpTradeLondon && SessionMatches(InpLondonStartUTC, InpLondonEndUTC, hour)) return true;
   if(InpTradeNewYork && SessionMatches(InpNewYorkStartUTC, InpNewYorkEndUTC, hour)) return true;
   if(InpTradeAsia && SessionMatches(InpAsiaStartUTC, InpAsiaEndUTC, hour)) return true;
   return false;
}
bool IsWeekend()
{
   MqlDateTime parts; TimeToStruct(TimeCurrent(), parts);
   return parts.day_of_week == 0 || parts.day_of_week == 6;
}
bool MarketFilterBlocked(const int direction, string &reason)
{
   long trade_mode = SymbolInfoInteger(_Symbol, SYMBOL_TRADE_MODE);
   if(trade_mode == SYMBOL_TRADE_MODE_DISABLED || trade_mode == SYMBOL_TRADE_MODE_CLOSEONLY) { reason = "Symbol is disabled or close-only"; return true; }
   if(trade_mode == SYMBOL_TRADE_MODE_LONGONLY && direction < 0) { reason = "Symbol allows long positions only"; return true; }
   if(trade_mode == SYMBOL_TRADE_MODE_SHORTONLY && direction > 0) { reason = "Symbol allows short positions only"; return true; }
   if(IsWeekend()) { reason = "Weekend market filter"; return true; }
   if(IsNewsBlocked()) { reason = "High-impact news blackout"; return true; }
   if(InpBlockWhenNewsUnavailable && NewsDataUnavailable()) { reason = "News data unavailable and fail-closed mode is enabled"; return true; }
   if(!IsTradeSessionOpen()) { reason = "Outside enabled trading sessions"; return true; }
   if(!g_metrics.Valid || !g_bars.Valid) { reason = "Waiting for sufficient tick and closed-bar data"; return true; }
   if(g_metrics.SpreadPoints > g_metrics.DynamicSpreadPoints) { reason = StringFormat("Spread %.1f exceeds dynamic cap %.1f points", g_metrics.SpreadPoints, g_metrics.DynamicSpreadPoints); return true; }
   if(g_metrics.ATRPoints < InpMinATRPoints || g_metrics.ATRPoints > InpMaxATRPoints) { reason = "ATR volatility filter blocked entry"; return true; }
   if(g_metrics.TickCount < InpMinTickCount || g_metrics.TickFrequency < InpMinTickFrequency) { reason = "Insufficient tick liquidity or activity"; return true; }
   if(g_metrics.VolumeAvailable && g_metrics.TickVolume < InpMinTickVolume) { reason = "Insufficient tick volume"; return true; }
   if(g_metrics.NoiseRatio > InpMaxNoiseRatio) { reason = "Tick flow is too noisy for directional momentum"; return true; }
   if(g_metrics.MaxTickJumpATR > InpMaxTickJumpATR) { reason = "Abnormal tick spike detected"; return true; }
   if(g_metrics.ExtensionATR > InpMaxExtensionATR) { reason = "Price is overextended from M1 EMA"; return true; }
   double breakout = direction > 0 ? g_metrics.BreakoutUpATR : g_metrics.BreakoutDownATR;
   if(InpRequireBreakout && breakout < InpMinBreakoutATR) { reason = "No confirmed structural breakout"; return true; }
   if(breakout > InpMaxBreakoutATR) { reason = "Breakout is exhausted or overextended"; return true; }
   if(InpUseADXFilter)
   {
      if(g_bars.ADX < InpMinADX) { reason = "M5 ADX indicates a sideways market"; return true; }
      if(direction > 0 && g_bars.PlusDI <= g_bars.MinusDI) { reason = "M5 directional movement is not bullish"; return true; }
      if(direction < 0 && g_bars.MinusDI <= g_bars.PlusDI) { reason = "M5 directional movement is not bearish"; return true; }
   }
   if(InpUseM5TrendFilter)
   {
      if(direction > 0 && (g_bars.M5Fast <= g_bars.M5Slow || g_bars.M5Close <= g_bars.M5Slow)) { reason = "M5 trend confirmation is not bullish"; return true; }
      if(direction < 0 && (g_bars.M5Fast >= g_bars.M5Slow || g_bars.M5Close >= g_bars.M5Slow)) { reason = "M5 trend confirmation is not bearish"; return true; }
   }
   reason = "";
   return false;
}
bool DirectionQualifies(const int direction)
{
   double confidence = direction > 0 ? g_metrics.BuyConfidence : g_metrics.SellConfidence;
   if(confidence < InpEntryConfidence) return false;
   if(direction * g_metrics.Velocity < g_metrics.VelocityThreshold) return false;
   if(direction * g_metrics.Acceleration < g_metrics.AccelerationThreshold * 0.55) return false;
   if(direction * g_metrics.DirectionalPressure < InpPressureThreshold) return false;
   return true;
}
void ResetSignalStreaks() { g_buy_streak = 0; g_sell_streak = 0; g_buy_signal_since = 0; g_sell_signal_since = 0; }
bool IsSuccessfulRetcode(const uint retcode) { return retcode == TRADE_RETCODE_DONE || retcode == TRADE_RETCODE_DONE_PARTIAL || retcode == TRADE_RETCODE_PLACED; }
void RegisterExecutionFailure(const uint retcode, const string description)
{
   g_risk.ExecutionFailures++;
   g_risk.LastFailure = TimeCurrent();
   if(g_risk.ExecutionFailures >= InpMaxExecutionFailures)
   {
      g_risk.PauseUntil = TimeCurrent() + InpFailurePauseMinutes * 60;
      g_risk.ExecutionFailures = 0;
      SetReason(StringFormat("Execution failure limit reached. Trading paused until %s.", TimeToString(g_risk.PauseUntil, TIME_DATE | TIME_MINUTES)), true);
   }
   else SetReason(StringFormat("Order rejected/failed: %u %s. No blind retry; fresh signal and cooldown required.", retcode, description), true);
   SaveRiskState();
   ResetSignalStreaks();
}
void ExecuteEntry(const int direction)
{
   string blocked_reason = "";
   if(TradingBlocked(blocked_reason)) { SetReason(blocked_reason, false); ResetSignalStreaks(); return; }
   if(HasAnyPositionOnCurrentSymbol()) { SetReason("Entry blocked: a position already exists on this symbol", false); ResetSignalStreaks(); return; }
   if(CountOwnPositions() >= InpMaxPositions) { SetReason("Entry blocked: maximum simultaneous EA positions reached", false); ResetSignalStreaks(); return; }
   datetime now = TimeCurrent();
   if(g_risk.LastEntry > 0 && now - g_risk.LastEntry < InpEntryCooldownSeconds) { SetReason("Entry cooldown active", false); return; }
   if(g_risk.LastExit > 0 && now - g_risk.LastExit < InpExitCooldownSeconds) { SetReason("Post-exit cooldown active; revenge trading is prohibited", false); return; }
   if(g_risk.LastFailure > 0 && now - g_risk.LastFailure < InpFailureCooldownSeconds) { SetReason("Execution-failure cooldown active", false); return; }
   if(g_risk.TradesToday >= InpMaxTradesPerDay) { SetReason("Maximum EA entries for today reached", false); return; }
   if(MarketFilterBlocked(direction, blocked_reason)) { SetReason(blocked_reason, false); ResetSignalStreaks(); return; }
   double sl = 0.0; double tp = 0.0; double risk_distance = 0.0;
   if(!CalculateStops(direction, sl, tp, risk_distance)) { SetReason("Could not calculate broker-valid adaptive stops", true); ResetSignalStreaks(); return; }
   double entry = direction > 0 ? g_tick.ask : g_tick.bid;
   LotPlan plan;
   if(!ComputeLotPlan(direction, entry, sl, plan)) { SetReason("Lot sizing skipped: " + plan.Reason, true); ResetSignalStreaks(); return; }
   string order_comment = StringFormat("XMS %s C%.0f", direction > 0 ? "BUY" : "SELL", direction > 0 ? g_metrics.BuyConfidence : g_metrics.SellConfidence);
   ResetLastError();
   bool sent = direction > 0 ? g_trade.Buy(plan.Lots, _Symbol, 0.0, sl, tp, order_comment) : g_trade.Sell(plan.Lots, _Symbol, 0.0, sl, tp, order_comment);
   uint retcode = g_trade.ResultRetcode();
   if(!sent || !IsSuccessfulRetcode(retcode)) { RegisterExecutionFailure(retcode, g_trade.ResultRetcodeDescription()); return; }
   double fill = g_trade.ResultPrice();
   double slippage_points = fill > 0.0 ? MathAbs(fill - entry) / _Point : 0.0;
   g_risk.ExecutionFailures = 0; g_risk.LastEntry = now; g_risk.TradesToday++;
   CopyLotPlan(plan, g_indicative_plan);
   SetReason(StringFormat("OPEN %s lots=%.2f sl=%.5f tp=%.5f risk=%.2f (%.2f%%) retcode=%u slippage=%.1f points", direction > 0 ? "BUY" : "SELL", plan.Lots, sl, tp, plan.RiskMoney, plan.RiskPercent, retcode, slippage_points), true);
   if(slippage_points > InpMaxSlippagePoints)
   {
      g_risk.RiskLock = true;
      SetReason(StringFormat("Excessive entry slippage %.1f points. Risk lock engaged and EA positions will be closed.", slippage_points), true);
   }
   SaveRiskState();
   ResetSignalStreaks();
   if(g_risk.RiskLock) ManageOpenPositions();
}
void EvaluateEntry()
{
   if(!g_metrics.Valid || HasAnyPositionOnCurrentSymbol()) { ResetSignalStreaks(); return; }
   ulong now_msc = g_metrics.LastUpdateMsc;
   if(g_last_signal_evaluation > 0 && now_msc - g_last_signal_evaluation < (ulong)InpSignalEvaluationMs) return;
   g_last_signal_evaluation = now_msc;
   string blocked_reason = "";
   if(TradingBlocked(blocked_reason)) { ResetSignalStreaks(); return; }
   bool buy = DirectionQualifies(1); bool sell = DirectionQualifies(-1);
   if(buy && !sell)
   {
      if(g_buy_streak == 0) g_buy_signal_since = now_msc;
      g_buy_streak++; g_sell_streak = 0; g_sell_signal_since = 0;
   }
   else if(sell && !buy)
   {
      if(g_sell_streak == 0) g_sell_signal_since = now_msc;
      g_sell_streak++; g_buy_streak = 0; g_buy_signal_since = 0;
   }
   else { ResetSignalStreaks(); return; }
   int direction = g_buy_streak >= InpRequiredSignalStreak ? 1 : (g_sell_streak >= InpRequiredSignalStreak ? -1 : 0);
   if(direction == 0) return;
   ulong since = direction > 0 ? g_buy_signal_since : g_sell_signal_since;
   if(now_msc - since < (ulong)InpExecutionDelayMs) return;
   ExecuteEntry(direction);
}
int FindStateIndex(const ulong identifier)
{
   for(int i = 0; i < ArraySize(g_states); i++) if(g_states[i].Identifier == identifier) return i;
   return -1;
}
int EnsurePositionState(const ulong ticket)
{
   ulong identifier = (ulong)PositionGetInteger(POSITION_IDENTIFIER);
   int index = FindStateIndex(identifier);
   int current_direction = PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY ? 1 : -1;
   if(index >= 0 && g_states[index].Direction == current_direction) { g_states[index].Ticket = ticket; return index; }
   if(index >= 0) DeletePositionState(index);
   PositionState state;
   state.Identifier = identifier; state.Ticket = ticket;
   state.Direction = current_direction;
   double open = PositionGetDouble(POSITION_PRICE_OPEN);
   double current_sl = PositionGetDouble(POSITION_SL);
   state.OpenTime = (datetime)PositionGetInteger(POSITION_TIME);
   state.OriginalSL = LoadPositionValue(identifier, "OSL", current_sl);
   state.InitialRiskPrice = LoadPositionValue(identifier, "IR", 0.0);
   state.ExtremePrice = LoadPositionValue(identifier, "EXT", 0.0);
   state.WeakSinceMsc = 0;
   state.BreakEven = current_sl > 0.0 && (state.Direction > 0 ? current_sl >= open : current_sl <= open);
   if(state.OriginalSL <= 0.0) state.OriginalSL = current_sl;
   if(state.InitialRiskPrice <= 0.0) state.InitialRiskPrice = state.OriginalSL > 0.0 ? MathAbs(open - state.OriginalSL) : MathMax(g_bars.ATR * InpSLATR, 2.0 * _Point);
   if(state.ExtremePrice <= 0.0) state.ExtremePrice = state.Direction > 0 ? g_tick.bid : g_tick.ask;
   index = ArraySize(g_states);
   ArrayResize(g_states, index + 1);
   g_states[index] = state;
   SavePositionValue(identifier, "OSL", state.OriginalSL);
   SavePositionValue(identifier, "IR", state.InitialRiskPrice);
   SavePositionValue(identifier, "EXT", state.ExtremePrice);
   return index;
}
void DeletePositionState(const int index)
{
   ulong identifier = g_states[index].Identifier;
   if(!IsTester())
   {
      GlobalVariableDel(PositionKey(identifier, "OSL"));
      GlobalVariableDel(PositionKey(identifier, "IR"));
      GlobalVariableDel(PositionKey(identifier, "EXT"));
   }
   ArrayRemove(g_states, index, 1);
}
void CleanOrphanStates()
{
   for(int i = ArraySize(g_states) - 1; i >= 0; i--)
   {
      bool found = false;
      for(int j = 0; j < PositionsTotal(); j++)
      {
         if(PositionGetTicket(j) != 0 && (ulong)PositionGetInteger(POSITION_IDENTIFIER) == g_states[i].Identifier) { found = true; break; }
      }
      if(!found) DeletePositionState(i);
   }
}
double EstimatePositionCosts(const double volume)
{
   return volume * InpCommissionPerLotRoundTurn + MathAbs(volume) * InpSlippageCostPoints * g_point_value_per_lot;
}
bool SelectPositionByIdentifier(const ulong identifier)
{
   for(int i = 0; i < PositionsTotal(); i++)
   {
      if(PositionGetTicket(i) != 0 && (ulong)PositionGetInteger(POSITION_IDENTIFIER) == identifier) return true;
   }
   return false;
}
bool CloseOwnPosition(const ulong ticket, const string reason)
{
   datetime now = TimeCurrent();
   if(ticket == g_last_close_ticket && now - g_last_close_attempt < 3) return false;
   g_last_close_ticket = ticket;
   g_last_close_attempt = now;
   ResetLastError();
   bool sent = g_trade.PositionClose(ticket, (ulong)InpMaxSlippagePoints);
   uint retcode = g_trade.ResultRetcode();
   if(!sent || !IsSuccessfulRetcode(retcode))
   {
      SetReason(StringFormat("Close failed ticket=%I64u retcode=%u %s error=%d", ticket, retcode, g_trade.ResultRetcodeDescription(), GetLastError()), true);
      return false;
   }
   g_risk.LastExit = TimeCurrent();
   SaveRiskState();
   SetReason(StringFormat("CLOSE ticket=%I64u reason=%s retcode=%u", ticket, reason, retcode), true);
   ResetSignalStreaks();
   return true;
}
bool ModifyPositionStop(const ulong ticket, const double new_sl, const double current_tp, const int direction)
{
   double normalized_sl = NormalizeTradablePrice(new_sl);
   double stops = (double)SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL) * _Point;
   double freeze = (double)SymbolInfoInteger(_Symbol, SYMBOL_TRADE_FREEZE_LEVEL) * _Point;
   double required = MathMax(stops, freeze) + _Point;
   if(direction > 0 && (normalized_sl <= 0.0 || g_tick.bid - normalized_sl < required)) return false;
   if(direction < 0 && (normalized_sl <= 0.0 || normalized_sl - g_tick.ask < required)) return false;
   if(current_tp > 0.0)
   {
      if(direction > 0 && MathAbs(current_tp - g_tick.bid) < freeze) return false;
      if(direction < 0 && MathAbs(current_tp - g_tick.ask) < freeze) return false;
   }
   ResetLastError();
   bool sent = g_trade.PositionModify(ticket, normalized_sl, current_tp);
   uint retcode = g_trade.ResultRetcode();
   if(!sent || !IsSuccessfulRetcode(retcode))
   {
      SetReason(StringFormat("Stop modification failed ticket=%I64u retcode=%u %s error=%d", ticket, retcode, g_trade.ResultRetcodeDescription(), GetLastError()), true);
      return false;
   }
   return true;
}
void ProtectUnstoppedPosition(const int state_index)
{
   ulong ticket = g_states[state_index].Ticket;
   int direction = g_states[state_index].Direction;
   double open = PositionGetDouble(POSITION_PRICE_OPEN);
   double tp = PositionGetDouble(POSITION_TP);
   double distance = MathMax(g_bars.ATR * InpMaxSLATR, (g_metrics.SpreadPoints + InpMinStopBufferPoints) * _Point);
   double sl = direction > 0 ? g_tick.bid - distance : g_tick.ask + distance;
   if(ModifyPositionStop(ticket, sl, tp, direction))
   {
      g_states[state_index].OriginalSL = NormalizeTradablePrice(sl);
      g_states[state_index].InitialRiskPrice = MathAbs(open - g_states[state_index].OriginalSL);
      SavePositionValue(g_states[state_index].Identifier, "OSL", g_states[state_index].OriginalSL);
      SavePositionValue(g_states[state_index].Identifier, "IR", g_states[state_index].InitialRiskPrice);
      SetReason(StringFormat("Broker-side SL installed on previously unprotected ticket=%I64u", ticket), true);
   }
   else
   {
      SetReason(StringFormat("Unable to protect unstopped ticket=%I64u; closing it to avoid unprotected exposure.", ticket), true);
      CloseOwnPosition(ticket, "UNPROTECTED_POSITION");
   }
}
bool MomentumExitRequired(const int state_index, string &reason)
{
   reason = "";
   if(!g_metrics.Valid || TimeCurrent() - g_tick.time > 5 || TimeCurrent() - g_states[state_index].OpenTime < InpMinPositionAgeForSignalExitSec) return false;
   int direction = g_states[state_index].Direction;
   double own_confidence = direction > 0 ? g_metrics.BuyConfidence : g_metrics.SellConfidence;
   double opposite_confidence = direction > 0 ? g_metrics.SellConfidence : g_metrics.BuyConfidence;
   double directed_velocity = direction * g_metrics.Velocity;
   double directed_pressure = direction * g_metrics.DirectionalPressure;
   if(opposite_confidence >= InpReversalExitConfidence && directed_velocity < 0.0 && directed_pressure < 0.0) { reason = "MOMENTUM_REVERSAL"; return true; }
   bool weak = own_confidence < InpExitConfidence;
   bool invalid = directed_pressure < -InpPressureThreshold && directed_velocity < -g_metrics.VelocityThreshold * 0.5;
   if(weak || invalid)
   {
      if(g_states[state_index].WeakSinceMsc == 0) g_states[state_index].WeakSinceMsc = g_metrics.LastUpdateMsc;
      if(g_metrics.LastUpdateMsc - g_states[state_index].WeakSinceMsc >= (ulong)InpWeakExitConfirmationMs)
      {
         reason = invalid ? "ORIGINAL_MOMENTUM_INVALID" : "MOMENTUM_EXHAUSTED";
         return true;
      }
   }
   else g_states[state_index].WeakSinceMsc = 0;
   return false;
}
void ManageBreakEvenAndTrail(const int state_index)
{
   if(!g_bars.Valid || g_bars.ATR <= 0.0) return;
   PositionState &state = g_states[state_index];
   if(!SelectPositionByIdentifier(state.Identifier)) return;
   int direction = state.Direction;
   double open = PositionGetDouble(POSITION_PRICE_OPEN);
   double current_sl = PositionGetDouble(POSITION_SL);
   double current_tp = PositionGetDouble(POSITION_TP);
   double volume = PositionGetDouble(POSITION_VOLUME);
   double favorable_price = direction > 0 ? g_tick.bid : g_tick.ask;
   if(direction > 0) state.ExtremePrice = MathMax(state.ExtremePrice, favorable_price);
   else state.ExtremePrice = state.ExtremePrice <= 0.0 ? favorable_price : MathMin(state.ExtremePrice, favorable_price);
   double costs = EstimatePositionCosts(volume);
   double net_profit = PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP) - costs;
   double initial_risk_money = state.InitialRiskPrice / _Point * g_point_value_per_lot * volume;
   if(initial_risk_money <= 0.0) return;
   double r_profit = net_profit / initial_risk_money;
   double candidate = current_sl;
   bool candidate_valid = current_sl > 0.0;
   bool break_even_active = false;
   bool trail_active = false;
   if(r_profit >= InpBreakEvenR)
   {
      double denominator = g_point_value_per_lot * volume;
      double cost_price = denominator > 0.0 ? costs * _Point / denominator : 0.0;
      double break_even = open + direction * (cost_price + InpBreakEvenBufferPoints * _Point);
      if(!candidate_valid || (direction > 0 && break_even > candidate) || (direction < 0 && break_even < candidate)) { candidate = break_even; candidate_valid = true; }
      break_even_active = true;
      state.BreakEven = true;
   }
   if(r_profit >= InpTrailStartR)
   {
      trail_active = true;
      double trail = state.ExtremePrice - direction * g_bars.ATR * InpTrailATR;
      if(!candidate_valid || (direction > 0 && trail > candidate) || (direction < 0 && trail < candidate)) { candidate = trail; candidate_valid = true; }
   }
   if(!candidate_valid) return;
   double improvement = direction > 0 ? candidate - current_sl : current_sl - candidate;
   double required_improvement = trail_active ? InpTrailStepPoints * _Point : _Point;
   if(current_sl > 0.0 && improvement < required_improvement) return;
   if(current_sl > 0.0 && improvement <= 0.0) return;
   if(ModifyPositionStop(state.Ticket, candidate, current_tp, direction))
   {
      SavePositionValue(state.Identifier, "EXT", state.ExtremePrice);
      if(break_even_active && !trail_active) SetReason(StringFormat("Break-even/protective stop updated ticket=%I64u sl=%.5f R=%.2f", state.Ticket, candidate, r_profit), true);
      else if(TimeCurrent() - g_last_trail_log >= 10)
      {
         SetReason(StringFormat("Trailing stop updated ticket=%I64u sl=%.5f R=%.2f", state.Ticket, candidate, r_profit), true);
         g_last_trail_log = TimeCurrent();
      }
   }
}
void ManageOpenPositions()
{
   if(g_tick.bid <= 0.0 || g_tick.ask <= 0.0) return;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0 || !IsOwnCurrentSymbolSelected()) continue;
      int state_index = EnsurePositionState(ticket);
      string protection_reason = "";
      if(g_risk.Emergency) protection_reason = "EMERGENCY_STOP";
      else if(g_risk.RiskLock) protection_reason = "DRAWDOWN_OR_EXECUTION_LOCK";
      else if(g_risk.DailyLock) protection_reason = "DAILY_LOSS_LIMIT";
      if(protection_reason != "") { CloseOwnPosition(ticket, protection_reason); continue; }
      if(PositionGetDouble(POSITION_SL) <= 0.0) { ProtectUnstoppedPosition(state_index); continue; }
      if(InpMaxTradeDurationMinutes > 0 && TimeCurrent() - g_states[state_index].OpenTime >= InpMaxTradeDurationMinutes * 60)
      {
         CloseOwnPosition(ticket, "MAX_TRADE_DURATION");
         continue;
      }
      string exit_reason = "";
      if(MomentumExitRequired(state_index, exit_reason)) { CloseOwnPosition(ticket, exit_reason); continue; }
      ManageBreakEvenAndTrail(state_index);
   }
   CleanOrphanStates();
}
bool IsClosingDealEntry(const long entry) { return entry == DEAL_ENTRY_OUT || entry == DEAL_ENTRY_OUT_BY || entry == DEAL_ENTRY_INOUT; }
double DealNetProfit(const ulong ticket)
{
   return HistoryDealGetDouble(ticket, DEAL_PROFIT) + HistoryDealGetDouble(ticket, DEAL_SWAP) + HistoryDealGetDouble(ticket, DEAL_COMMISSION) + HistoryDealGetDouble(ticket, DEAL_FEE);
}
bool IsOwnClosingDeal(const ulong ticket)
{
   if(!HistoryDealSelect(ticket)) return false;
   return HistoryDealGetInteger(ticket, DEAL_MAGIC) == InpMagicNumber && HistoryDealGetString(ticket, DEAL_SYMBOL) == _Symbol && IsClosingDealEntry(HistoryDealGetInteger(ticket, DEAL_ENTRY));
}
void AccumulateStats(const double net_profit)
{
   g_stats.Trades++; g_stats.TotalPL += net_profit;
   if(net_profit > 0.0) { g_stats.Wins++; g_stats.GrossProfit += net_profit; }
   else if(net_profit < 0.0) { g_stats.Losses++; g_stats.GrossLoss += MathAbs(net_profit); }
}
void RegisterClosedDeal(const ulong ticket, const bool update_stats)
{
   if(!IsOwnClosingDeal(ticket)) return;
   double net_profit = DealNetProfit(ticket);
   if(update_stats) AccumulateStats(net_profit);
   if(net_profit < 0.0) g_risk.LossStreak++;
   else g_risk.LossStreak = 0;
   if(InpMaxConsecutiveLosses > 0 && g_risk.LossStreak >= InpMaxConsecutiveLosses && TimeCurrent() >= g_risk.PauseUntil)
   {
      g_risk.PauseUntil = TimeCurrent() + InpLossPauseMinutes * 60;
      SetReason(StringFormat("Consecutive loss pause triggered after %d losses until %s.", g_risk.LossStreak, TimeToString(g_risk.PauseUntil, TIME_DATE | TIME_MINUTES)), true);
   }
   if(ticket > g_risk.LastDealTicket) g_risk.LastDealTicket = ticket;
}
void ScanStatistics()
{
   g_stats.Trades = 0; g_stats.Wins = 0; g_stats.Losses = 0;
   g_stats.TotalPL = 0.0; g_stats.GrossProfit = 0.0; g_stats.GrossLoss = 0.0;
   ulong maximum_ticket = g_risk.LastDealTicket;
   if(HistorySelect(0, TimeCurrent()))
   {
      for(int i = 0; i < HistoryDealsTotal(); i++)
      {
         ulong ticket = HistoryDealGetTicket(i);
         if(ticket == 0 || !IsOwnClosingDeal(ticket)) continue;
         if(!IsTester()) AccumulateStats(DealNetProfit(ticket));
         if(ticket > maximum_ticket) maximum_ticket = ticket;
      }
   }
   if(g_risk.FirstRun) { g_risk.LastDealTicket = maximum_ticket; SaveRiskState(); }
}
void ProcessNewClosedDeals(const bool full_history, const bool stats_already_counted)
{
   datetime from = full_history ? 0 : TimeCurrent() - 7 * 86400;
   bool changed = false;
   if(HistorySelect(from, TimeCurrent()))
   {
      for(int i = 0; i < HistoryDealsTotal(); i++)
      {
         ulong ticket = HistoryDealGetTicket(i);
         if(ticket == 0 || ticket <= g_risk.LastDealTicket || !IsOwnClosingDeal(ticket)) continue;
         RegisterClosedDeal(ticket, !stats_already_counted);
         changed = true;
      }
   }
   if(changed) { SaveRiskState(); CleanOrphanStates(); }
   g_last_deal_scan = TimeCurrent();
}
void UpdateIndicativePlan()
{
   double sl = 0.0; double tp = 0.0; double risk_distance = 0.0;
   if(!CalculateStops(1, sl, tp, risk_distance))
   {
      ClearLotPlan(g_indicative_plan);
      g_indicative_plan.Reason = "Indicative stops unavailable";
      return;
   }
   LotPlan plan;
   ComputeLotPlan(1, g_tick.ask, sl, plan);
   CopyLotPlan(plan, g_indicative_plan);
}
string TradingStatusText()
{
   string reason = "";
   if(TradingBlocked(reason)) return "PAUSED | " + reason;
   if(CountOwnPositions() > 0) return "MANAGING POSITIONS";
   return "SCANNING LIVE TICKS";
}
string MarketConditionText()
{
   if(IsNewsBlocked()) return "NEWS BLACKOUT";
   if(!IsTradeSessionOpen()) return "SESSION CLOSED";
   if(!g_metrics.Valid || !g_bars.Valid) return "WAITING FOR DATA";
   if(g_metrics.MaxTickJumpATR > InpMaxTickJumpATR || g_metrics.ATRPoints > InpMaxATRPoints) return "ABNORMAL VOLATILITY";
   if(g_metrics.SpreadPoints > g_metrics.DynamicSpreadPoints) return "SPREAD TOO HIGH";
   if(g_metrics.NoiseRatio > InpMaxNoiseRatio) return "NOISY TICK FLOW";
   if(InpUseADXFilter && g_bars.ADX < InpMinADX) return "SIDEWAYS / LOW ADX";
   if(g_metrics.BuyConfidence >= InpEntryConfidence && g_metrics.BuyConfidence > g_metrics.SellConfidence) return "BULLISH MOMENTUM";
   if(g_metrics.SellConfidence >= InpEntryConfidence && g_metrics.SellConfidence > g_metrics.BuyConfidence) return "BEARISH MOMENTUM";
   return "NOISE / LOW MOMENTUM";
}
void SetLabel(const string name, const int x, const int y, const string text, const color clr, const int font_size)
{
   string object_name = g_dash_prefix + name;
   if(ObjectFind(0, object_name) < 0)
   {
      ObjectCreate(0, object_name, OBJ_LABEL, 0, 0, 0);
      ObjectSetInteger(0, object_name, OBJPROP_CORNER, CORNER_LEFT_UPPER);
      ObjectSetInteger(0, object_name, OBJPROP_ANCHOR, ANCHOR_LEFT_UPPER);
      ObjectSetInteger(0, object_name, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, object_name, OBJPROP_HIDDEN, true);
      ObjectSetInteger(0, object_name, OBJPROP_ZORDER, 2);
      ObjectSetString(0, object_name, OBJPROP_FONT, "Segoe UI");
   }
   ObjectSetInteger(0, object_name, OBJPROP_XDISTANCE, x);
   ObjectSetInteger(0, object_name, OBJPROP_YDISTANCE, y);
   ObjectSetInteger(0, object_name, OBJPROP_COLOR, clr);
   ObjectSetInteger(0, object_name, OBJPROP_FONTSIZE, font_size);
   ObjectSetString(0, object_name, OBJPROP_TEXT, text);
}
void SetButton(const string name, const int x, const int y, const int width, const string text, const color background)
{
   string object_name = g_dash_prefix + name;
   if(ObjectFind(0, object_name) < 0)
   {
      ObjectCreate(0, object_name, OBJ_BUTTON, 0, 0, 0);
      ObjectSetInteger(0, object_name, OBJPROP_CORNER, CORNER_LEFT_UPPER);
      ObjectSetInteger(0, object_name, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, object_name, OBJPROP_HIDDEN, true);
      ObjectSetInteger(0, object_name, OBJPROP_ZORDER, 3);
      ObjectSetString(0, object_name, OBJPROP_FONT, "Segoe UI");
      ObjectSetInteger(0, object_name, OBJPROP_FONTSIZE, 9);
      ObjectSetInteger(0, object_name, OBJPROP_COLOR, clrWhite);
   }
   ObjectSetInteger(0, object_name, OBJPROP_XDISTANCE, x);
   ObjectSetInteger(0, object_name, OBJPROP_YDISTANCE, y);
   ObjectSetInteger(0, object_name, OBJPROP_XSIZE, width);
   ObjectSetInteger(0, object_name, OBJPROP_YSIZE, 28);
   ObjectSetInteger(0, object_name, OBJPROP_BGCOLOR, background);
   ObjectSetString(0, object_name, OBJPROP_TEXT, text);
   ObjectSetInteger(0, object_name, OBJPROP_STATE, false);
}
void CreateDashboard()
{
   if(!InpShowDashboard || IsOptimization()) return;
   string background = g_dash_prefix + "BACKGROUND";
   if(ObjectFind(0, background) < 0) ObjectCreate(0, background, OBJ_RECTANGLE_LABEL, 0, 0, 0);
   ObjectSetInteger(0, background, OBJPROP_CORNER, CORNER_LEFT_UPPER);
   ObjectSetInteger(0, background, OBJPROP_XDISTANCE, InpDashboardX);
   ObjectSetInteger(0, background, OBJPROP_YDISTANCE, InpDashboardY);
   ObjectSetInteger(0, background, OBJPROP_XSIZE, DASHBOARD_WIDTH);
   ObjectSetInteger(0, background, OBJPROP_YSIZE, DASHBOARD_HEIGHT);
   ObjectSetInteger(0, background, OBJPROP_BGCOLOR, clrBlack);
   ObjectSetInteger(0, background, OBJPROP_COLOR, clrDodgerBlue);
   ObjectSetInteger(0, background, OBJPROP_BORDER_TYPE, BORDER_FLAT);
   ObjectSetInteger(0, background, OBJPROP_SELECTABLE, false);
   ObjectSetInteger(0, background, OBJPROP_HIDDEN, true);
   ObjectSetInteger(0, background, OBJPROP_ZORDER, 1);
   SetButton("BTN_START", InpDashboardX + 14, InpDashboardY + 66, 145, "Start", clrSeaGreen);
   SetButton("BTN_PAUSE", InpDashboardX + 177, InpDashboardY + 66, 145, "Pause", clrDarkGoldenrod);
   SetButton("BTN_EMERGENCY", InpDashboardX + 340, InpDashboardY + 66, 165, "Emergency Stop", clrFireBrick);
}
void DeleteDashboard() { ObjectsDeleteAll(0, g_dash_prefix); }
string ProfitFactorText()
{
   if(g_stats.GrossLoss <= 0.0) return g_stats.GrossProfit > 0.0 ? "INF" : "0.00";
   return DoubleToString(g_stats.GrossProfit / g_stats.GrossLoss, 2);
}
string RecoveryFactorText()
{
   if(g_risk.MaxDrawdownMoney <= 0.0) return g_stats.TotalPL > 0.0 ? "INF" : "0.00";
   return DoubleToString(g_stats.TotalPL / g_risk.MaxDrawdownMoney, 2);
}
void UpdateDashboard()
{
   if(!InpShowDashboard || IsOptimization()) return;
   CreateDashboard();
   int x = InpDashboardX + 16; int y = InpDashboardY; int right = InpDashboardX + 275;
   double equity = AccountInfoDouble(ACCOUNT_EQUITY);
   double balance = AccountInfoDouble(ACCOUNT_BALANCE);
   double free_margin = AccountInfoDouble(ACCOUNT_MARGIN_FREE);
   double margin = AccountInfoDouble(ACCOUNT_MARGIN);
   double win_rate = g_stats.Trades > 0 ? (double)g_stats.Wins / g_stats.Trades * 100.0 : 0.0;
   SetLabel("TITLE", x, y + 12, "XAUUSD  |  REAL-TIME MOMENTUM SCALPER", clrDodgerBlue, 13);
   SetLabel("STATUS", x, y + 38, TradingStatusText(), g_risk.Emergency || g_risk.RiskLock || g_risk.DailyLock ? clrRed : clrLime, 10);
   SetLabel("BALANCE", x, y + 108, StringFormat("Balance       %.2f", balance), clrWhite, 9);
   SetLabel("EQUITY", right, y + 108, StringFormat("Equity         %.2f", equity), clrWhite, 9);
   SetLabel("FREE_MARGIN", x, y + 132, StringFormat("Free margin   %.2f", free_margin), clrWhite, 9);
   SetLabel("MARGIN", right, y + 132, StringFormat("Used margin    %.2f", margin), clrWhite, 9);
   SetLabel("LOT", x, y + 160, StringFormat("Next BUY lot    %.2f", g_indicative_plan.Lots), clrWhite, 9);
   SetLabel("RISK", right, y + 160, StringFormat("Risk  %.2f / %.2f%%", g_indicative_plan.RiskMoney, g_indicative_plan.RiskPercent), clrWhite, 9);
   SetLabel("BUY_CONF", x, y + 192, StringFormat("BUY confidence       %5.1f", g_metrics.BuyConfidence), clrLime, 10);
   SetLabel("SELL_CONF", right, y + 192, StringFormat("SELL confidence      %5.1f", g_metrics.SellConfidence), clrRed, 10);
   SetLabel("VELOCITY", x, y + 220, StringFormat("Velocity       %.6f /s", g_metrics.Velocity), clrWhite, 9);
   SetLabel("ACCEL", right, y + 220, StringFormat("Acceleration  %.6f /s2", g_metrics.Acceleration), clrWhite, 9);
   SetLabel("PRESSURE", x, y + 244, StringFormat("Pressure %.3f | Noise %.2f", g_metrics.DirectionalPressure, g_metrics.NoiseRatio), clrWhite, 9);
   SetLabel("TICKS", right, y + 244, StringFormat("Ticks/s %.2f  Vol %.0f", g_metrics.TickFrequency, g_metrics.TickVolume), clrWhite, 9);
   SetLabel("MARKET", x, y + 274, "Market: " + MarketConditionText(), clrOrange, 10);
   SetLabel("SPREAD", x, y + 302, StringFormat("Spread %.1f / cap %.1f points", g_metrics.SpreadPoints, g_metrics.DynamicSpreadPoints), clrWhite, 9);
   SetLabel("ATR", right, y + 302, StringFormat("M1 ATR %.1f pts | M5 ADX %.1f", g_metrics.ATRPoints, g_bars.ADX), clrWhite, 9);
   SetLabel("POSITIONS", x, y + 330, StringFormat("Active EA positions: %d", CountOwnPositions()), clrWhite, 9);
   SetLabel("DAILY_PL", x, y + 358, StringFormat("Daily account P/L: %.2f", g_risk.DailyPL), g_risk.DailyPL >= 0.0 ? clrLime : clrRed, 10);
   SetLabel("TOTAL_PL", right, y + 358, StringFormat("Total EA P/L: %.2f", g_stats.TotalPL), g_stats.TotalPL >= 0.0 ? clrLime : clrRed, 10);
   SetLabel("WINRATE", x, y + 386, StringFormat("Win rate: %.1f%% (%d trades)", win_rate, g_stats.Trades), clrWhite, 9);
   SetLabel("PF", right, y + 386, "Profit factor: " + ProfitFactorText(), clrWhite, 9);
   SetLabel("CUR_DD", x, y + 414, StringFormat("Current equity DD: %.2f%%", g_risk.CurrentDrawdownPercent), clrOrange, 9);
   SetLabel("MAX_DD", right, y + 414, StringFormat("Max monitored DD: %.2f%%", g_risk.MaxDrawdownSeen), clrOrange, 9);
   SetLabel("RISK_STATE", x, y + 442, StringFormat("Risk multiplier: %.2f | Loss streak: %d | Trades today: %d", g_risk.RiskMultiplier, g_risk.LossStreak, g_risk.TradesToday), clrWhite, 9);
   SetLabel("EXPECTANCY", x, y + 470, StringFormat("Expectancy/trade: %.2f", g_stats.Trades > 0 ? g_stats.TotalPL / g_stats.Trades : 0.0), clrWhite, 9);
   SetLabel("RECOVERY", right, y + 470, "Recovery factor: " + RecoveryFactorText(), clrWhite, 9);
   SetLabel("NEWS", x, y + 498, StringFormat("News: %s | Manual blackouts: %d", g_news_available || IsTester() ? "ready/manual" : "unavailable", ArraySize(g_manual_news)), clrWhite, 9);
   SetLabel("EXEC", x, y + 526, StringFormat("Leverage 1:%I64d | PV/lot %.4f | Tick value %.4f", g_leverage, g_point_value_per_lot, g_tick_value), clrWhite, 9);
   SetLabel("REASON_HEADER", x, y + 558, "Last decision / rejection / execution reason", clrDodgerBlue, 9);
   string reason = g_last_reason;
   if(StringLen(reason) > 78) reason = StringSubstr(reason, 0, 78);
   SetLabel("REASON_1", x, y + 580, reason, clrWhite, 9);
   string reason_2 = "";
   if(StringLen(g_last_reason) > 78)
   {
      reason_2 = StringSubstr(g_last_reason, 78, 78);
      if(StringLen(g_last_reason) > 156) reason_2 = StringSubstr(reason_2, 0, 75) + "...";
   }
   SetLabel("REASON_2", x, y + 602, reason_2, clrWhite, 9);
   SetLabel("LOT_REASON", x, y + 632, "Lot: " + g_indicative_plan.Reason, clrGray, 8);
   SetLabel("RESET_HELP", x, y + 656, "Start clears Pause. Start twice within 10s resets latched protection.", clrGray, 8);
   SetLabel("RISK_HELP", x, y + 678, "Capital preservation overrides entries. No martingale/grid/averaging.", clrGray, 8);
   ChartRedraw();
}
void HandleStartButton()
{
   datetime now = TimeCurrent();
   if(g_risk.Emergency || g_risk.RiskLock)
   {
      if(now <= g_reset_armed_until)
      {
         g_risk.Emergency = false; g_risk.RiskLock = false; g_risk.UserPaused = false;
         g_risk.LossStreak = 0; g_risk.ExecutionFailures = 0; g_risk.PauseUntil = 0; g_reset_armed_until = 0;
         SetReason("Latched protection manually reset by confirmed double Start.", true);
      }
      else
      {
         g_reset_armed_until = now + 10;
         SetReason("Protection is latched. Press Start again within 10 seconds to confirm reset.", true);
      }
   }
   else
   {
      g_risk.UserPaused = false;
      SetReason("User pause cleared. Timed and daily protection remain enforced.", true);
   }
   SaveRiskState();
   UpdateDashboard();
}
void HandlePauseButton()
{
   g_risk.UserPaused = true;
   SaveRiskState();
   SetReason("User pause active. Existing positions remain under risk management.", true);
   UpdateDashboard();
}
void HandleEmergencyButton()
{
   g_risk.Emergency = true; g_risk.UserPaused = true;
   SaveRiskState();
   SetReason("EMERGENCY STOP engaged. Closing only positions owned by this EA.", true);
   SymbolInfoTick(_Symbol, g_tick);
   ManageOpenPositions();
   UpdateDashboard();
}
int OnInit()
{
   if(!ValidateInputs()) return INIT_PARAMETERS_INCORRECT;
   if(!SymbolSelect(_Symbol, true)) { Print("XAUUSD Momentum Scalper: unable to select chart symbol."); return INIT_FAILED; }
   g_trade.SetExpertMagicNumber((ulong)InpMagicNumber);
   g_trade.SetDeviationInPoints((ulong)InpMaxSlippagePoints);
   g_trade.SetTypeFillingBySymbol(_Symbol);
   g_trade.SetAsyncMode(false);
   if(!CreateIndicators()) { PrintFormat("XAUUSD Momentum Scalper: indicator initialization failed (%d).", GetLastError()); return INIT_FAILED; }
   datetime gmt = TimeGMT(); datetime server = TimeTradeServer();
   if(gmt > 0 && server > 0) g_server_gmt_offset = (int)(server - gmt);
   InitializeRiskState();
   ParseNewsInputs();
   UpdateBarCache();
   if(SymbolInfoTick(_Symbol, g_tick)) { UpdateMetrics(g_tick); UpdateCashValueCache(); }
   ScanStatistics();
   if(!g_risk.FirstRun) ProcessNewClosedDeals(true, true);
   UpdateDailyPL();
   UpdateRiskState();
   RefreshNewsCache();
   ManageOpenPositions();
   CreateDashboard();
   UpdateIndicativePlan();
   UpdateDashboard();
   if(!IsTester()) EventSetTimer(1);
   LogMessage(StringFormat("Initialized on %s. Leverage=1:%I64d contract=%.2f tick size=%.5f tick value=%.4f. Real ticks and closed-bar context only.", _Symbol, g_leverage, g_contract_size, g_tick_size, g_tick_value));
   SetReason("EA initialized. Scanning for confirmed momentum; capital protection is active.", true);
   g_initialized = true;
   return INIT_SUCCEEDED;
}
void OnDeinit(const int reason)
{
   if(!g_initialized)
   {
      ReleaseIndicators();
      return;
   }
   SaveRiskState();
   if(!IsTester()) EventKillTimer();
   DeleteDashboard();
   ReleaseIndicators();
   LogMessage(StringFormat("Deinitialized. Reason=%d. Open positions retain their broker-side stops.", reason));
}
void OnTick()
{
   if(!SymbolInfoTick(_Symbol, g_tick)) return;
   UpdateBarCache();
   UpdateMetrics(g_tick);
   datetime now = TimeCurrent();
   if(now != g_last_risk_update) UpdateRiskState();
   if(now - g_last_deal_scan >= 2) ProcessNewClosedDeals(false, false);
   if(now - g_last_cash_update >= 5) UpdateCashValueCache();
   ManageOpenPositions();
   EvaluateEntry();
   if(InpShowDashboard && (now - g_last_dashboard_update >= 1))
   {
      UpdateIndicativePlan();
      UpdateDashboard();
      g_last_dashboard_update = now;
   }
}
void OnTimer()
{
   SymbolInfoTick(_Symbol, g_tick);
   UpdateBarCache();
   UpdateRiskState();
   if(TimeCurrent() - g_last_deal_scan >= 2) ProcessNewClosedDeals(false, false);
   if(InpUseNewsFilter && !IsTester() && TimeCurrent() - g_last_news_refresh >= InpNewsRefreshMinutes * 60) RefreshNewsCache();
   ManageOpenPositions();
   UpdateIndicativePlan();
   UpdateDashboard();
   g_last_dashboard_update = TimeCurrent();
}
void OnChartEvent(const int id, const long &lparam, const double &dparam, const string &sparam)
{
   (void)lparam;
   (void)dparam;
   if(id != CHARTEVENT_OBJECT_CLICK) return;
   if(sparam == g_dash_prefix + "BTN_START") HandleStartButton();
   else if(sparam == g_dash_prefix + "BTN_PAUSE") HandlePauseButton();
   else if(sparam == g_dash_prefix + "BTN_EMERGENCY") HandleEmergencyButton();
}
